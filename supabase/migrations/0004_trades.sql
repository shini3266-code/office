-- 매매 기록. 결재를 벗어난 매매도 저장하고 "사고"로 표시한다.

create function public._ny_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'America/New_York')::date $$;

-- 수수료와 세금: 빈 칸은 0, 센트까지만
create function public._cost(p_from jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v numeric := coalesce(public._opt(p_from, p_key), 0);
begin
  if v <> round(v, 2) then perform public._fail('invalid_input', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;

create function public._has_split_since(p_user uuid, p_ticker text, p_date date, p_after_id bigint) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.trades where user_id = p_user and ticker = p_ticker and kind = 'split'
    and canceled_at is null and (trade_date > p_date or id > p_after_id))
$$;

create function public.record_trade(p_trade jsonb, p_request_id uuid) returns public.trades
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_kind text := coalesce(p_trade ->> 'kind', '');
  v_ticker text := public._ticker(p_trade ->> 'ticker');
  v_date date := public._date(p_trade, 'trade_date', 'America/New_York');
  v_qty numeric := public._pos(p_trade, 'quantity');
  v_price numeric := public._pos(p_trade, 'price');
  v_note text := nullif(btrim(coalesce(p_trade ->> 'accident_note', ''), E' \t\r\n'), '');
  v_codes text[] := '{}';
  v_proposal uuid;
  p public.proposals;
  r public.trades;
begin
  perform public._request(p_request_id);
  select * into r from public.trades where user_id = v_user and request_id = p_request_id;
  if found then return r; end if;
  if v_kind not in ('buy', 'sell') then perform public._fail('invalid_input', '{"field":"kind"}'); end if;
  if round(v_qty * v_price, 2) <= 0 then perform public._fail('invalid_input', '{"field":"quantity"}'); end if;
  if public._has_split_since(v_user, v_ticker, v_date, null) then perform public._fail('has_later_records'); end if;

  if public._blank(p_trade, 'proposal_id') then
    v_codes := v_codes || 'no_approval'::text;
  else
    begin
      v_proposal := (p_trade ->> 'proposal_id')::uuid;
    exception when others then perform public._fail('invalid_input', '{"field":"proposal_id"}');
    end;
    p := public._own_proposal(v_user, v_proposal);
    if p.status <> 'approved' then perform public._fail('wrong_status'); end if;
    if p.side <> v_kind or p.ticker <> v_ticker then perform public._fail('invalid_input', '{"field":"proposal_id"}'); end if;
    if v_date < (p.approved_at at time zone 'America/New_York')::date then v_codes := v_codes || 'before_approval'::text; end if;
    if v_date > (p.expires_at at time zone 'America/New_York')::date then v_codes := v_codes || 'expired'::text; end if;
    if v_kind = 'buy' and v_price > p.max_price_usd then v_codes := v_codes || 'over_price'::text; end if;
    if (select case v_kind
          when 'buy' then coalesce(sum(round(quantity * price, 2)), 0) + round(v_qty * v_price, 2) > p.amount_usd
          else coalesce(sum(quantity), 0) + v_qty > p.quantity end
        from public.trades where proposal_id = p.id and canceled_at is null) then
      v_codes := v_codes || 'over_amount'::text;
    end if;
  end if;

  if v_kind = 'sell' and v_qty > public._held(v_user, v_ticker) then
    perform public._fail('insufficient_shares',
      jsonb_build_object('available', trim_scale(public._held(v_user, v_ticker))::text));
  end if;
  if cardinality(v_codes) > 0 and v_note is null then
    perform public._fail('incomplete', jsonb_build_object('fields', '["accident_note"]'::jsonb, 'accident_codes', to_jsonb(v_codes)));
  end if;

  insert into public.trades (user_id, proposal_id, kind, ticker, trade_date, quantity, price, fee, tax, fx_rate,
                             accident_codes, accident_note, request_id)
  values (v_user, v_proposal, v_kind, v_ticker, v_date, v_qty, v_price, public._cost(p_trade, 'fee'),
          public._cost(p_trade, 'tax'), public._opt(p_trade, 'fx_rate'), v_codes,
          case when cardinality(v_codes) > 0 then left(v_note, 5000) end, p_request_id)
  returning * into r;
  if public._cash(v_user) < 0 then
    perform public._fail('cash_record_missing', jsonb_build_object('short', (-public._cash(v_user))::text));
  end if;
  insert into public.prices (user_id, ticker, price, price_date, batch_id) values (v_user, v_ticker, v_price, v_date, p_request_id);
  perform public._add_nav_point(v_user, 'trade', p_request_id);
  return r;
end $$;

create function public.record_inherited(p_holdings jsonb, p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  h jsonb;
  v_ticker text; v_qty numeric; v_price numeric;
begin
  perform public._request(p_request_id);
  if exists (select 1 from public.trades where user_id = v_user and request_id = p_request_id) then return; end if;
  if jsonb_typeof(p_holdings) is distinct from 'array' or jsonb_array_length(p_holdings) not between 1 and 200 then
    perform public._fail('invalid_input', '{"field":"holdings"}');
  end if;
  for h in select * from jsonb_array_elements(p_holdings) loop
    v_ticker := public._ticker(h ->> 'ticker');
    v_qty := public._pos(h, 'quantity');
    v_price := public._pos(h, 'price');
    if public._held(v_user, v_ticker) > 0 then
      perform public._fail('invalid_input', jsonb_build_object('field', 'ticker', 'ticker', v_ticker));
    end if;
    insert into public.trades (user_id, kind, ticker, trade_date, quantity, price, units_delta, request_id)
    values (v_user, 'inherited', v_ticker, public._ny_today(), v_qty, public._num(h, 'avg_cost'),
            public._units_for(public._equity(v_user), public._units(v_user), round(v_qty * v_price, 2), public._last_nav(v_user)), p_request_id);
    insert into public.prices (user_id, ticker, price, price_date, batch_id)
    values (v_user, v_ticker, v_price, public._ny_today(), p_request_id);
  end loop;
  perform public._add_nav_point(v_user, 'inherited', p_request_id);
end $$;

-- p_old주가 p_new주로 바뀐다. (10대 1 분할이면 new=10, old=1)
create function public.record_split(p_ticker text, p_new integer, p_old integer, p_price numeric, p_date date, p_request_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_ticker text := public._ticker(p_ticker);
  v_date date := public._check_date(p_date, 'America/New_York', 'date');
  v_price numeric := public._pos(jsonb_build_object('price', p_price::text), 'price');
  v_held numeric := public._held(v_user, v_ticker);
  p public.proposals;
begin
  perform public._request(p_request_id);
  if exists (select 1 from public.trades where user_id = v_user and request_id = p_request_id) then return; end if;
  if p_new is null or p_old is null or p_new not between 1 and 10000 or p_old not between 1 and 10000 or p_new = p_old then
    perform public._fail('invalid_input', '{"field":"ratio"}');
  end if;
  if v_held <= 0 then perform public._fail('insufficient_shares'); end if;
  -- 분할은 장이 열리기 전에 적용되므로, 그날의 매매는 이미 분할된 수량이다.
  if exists (select 1 from public.trades where user_id = v_user and ticker = v_ticker and canceled_at is null
      and (trade_date > v_date or trade_date = v_date and kind in ('buy', 'sell'))) then
    perform public._fail('has_later_records');
  end if;

  insert into public.trades (user_id, kind, ticker, trade_date, quantity, request_id)
  values (v_user, 'split', v_ticker, v_date, round(v_held * p_new / p_old, 8) - v_held, p_request_id);
  insert into public.prices (user_id, ticker, price, price_date, batch_id)
  values (v_user, v_ticker, v_price, greatest(v_date, (select max(price_date) from public.prices
    where user_id = v_user and ticker = v_ticker and voided_at is null)), p_request_id);

  -- 분할 전 단가와 수량으로 쓴 결재서는 그대로 쓸 수 없다.
  for p in select * from public.proposals where user_id = v_user and ticker = v_ticker and status in ('submitted', 'approved') loop
    update public.proposals set
      status = case when p.status = 'submitted' then 'draft'
                    when exists (select 1 from public.trades where proposal_id = p.id and canceled_at is null) then 'filled'
                    else 'withdrawn' end,
      submitted_at = case when p.status = 'submitted' then null else submitted_at end,
      ready_at = case when p.status = 'submitted' then null else ready_at end,
      updated_at = now()
    where id = p.id;
    perform public._log_proposal(p, 'split', '주식 분할로 정리');
  end loop;
  perform public._add_nav_point(v_user, 'split', p_request_id);
end $$;

create function public.cancel_trade(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
  t public.trades;
  v_point bigint;
begin
  select * into t from public.trades where id = p_id and user_id = v_user and canceled_at is null;
  if not found then perform public._fail('wrong_status'); end if;
  if public._has_split_since(v_user, t.ticker, t.trade_date, t.id) then perform public._fail('has_later_records'); end if;
  if t.kind = 'split' and exists (select 1 from public.trades where user_id = v_user and ticker = t.ticker
      and canceled_at is null and id > t.id) then
    perform public._fail('has_later_records');
  end if;

  update public.trades set canceled_at = now(), cancel_reason = v_reason where id = t.id;
  update public.prices set voided_at = now(), void_reason = v_reason
  where user_id = v_user and batch_id = t.request_id and ticker = t.ticker and voided_at is null;
  select id into v_point from public.nav_points where user_id = v_user and batch_id = t.request_id;
  update public.nav_points set voided_at = now() where id = v_point
    and not exists (select 1 from public.trades where user_id = v_user and request_id = t.request_id and canceled_at is null);
  update public.proposals set status = 'approved', updated_at = now() where id = t.proposal_id and status = 'filled';
  perform public._rebuild_nav(v_user, v_point);
end $$;
