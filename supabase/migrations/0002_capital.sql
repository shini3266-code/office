-- 현금, 현재가, 환율, 기준가. 모든 금액은 달러이고 센트 단위로 맞춘다.

create table public.trades (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  proposal_id uuid,
  kind text not null check (kind in ('buy', 'sell', 'inherited', 'split')),
  ticker text not null,
  trade_date date not null,
  -- 분할(split)은 늘거나 준 수량이라 음수일 수 있다.
  quantity numeric not null check (quantity > 0 or kind = 'split'),
  price numeric not null default 0 check (price >= 0),
  fee numeric not null default 0 check (fee >= 0),
  tax numeric not null default 0 check (tax >= 0),
  fx_rate numeric,
  -- 승계 종목은 현물 입금이라 좌수를 발행한다.
  units_delta numeric not null default 0,
  accident_codes text[] not null default '{}',
  accident_note text,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  cancel_reason text,
  unique (user_id, request_id, ticker)
);

create table public.cash_flows (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  kind text not null check (kind in ('deposit', 'withdrawal', 'dividend')),
  usd_amount numeric not null check (usd_amount > 0),
  krw_amount numeric,
  fx_rate numeric,
  fee_usd numeric,
  occurred_on date not null,
  units_delta numeric not null default 0,
  -- 금액을 고칠 때마다 고치기 전 금액과 사유를 쌓는다.
  corrections jsonb not null default '[]',
  request_id uuid not null,
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  cancel_reason text,
  unique (user_id, request_id)
);

create table public.prices (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  ticker text not null,
  price numeric not null check (price > 0),
  price_date date not null,
  batch_id uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);
create index prices_latest on public.prices (user_id, ticker, price_date desc, id desc);

create table public.fx_rates (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  krw_per_usd numeric not null check (krw_per_usd > 0),
  rate_date date not null,
  created_at timestamptz not null default now()
);
create index fx_rates_user on public.fx_rates (user_id, rate_date desc, id desc);

-- 자금, 매매, 현재가를 기록할 때마다 한 줄이 생긴다. batch_id는 그 기록의 request_id다.
-- 세 번호는 그때까지 쌓인 마지막 기록이라, 그 시점의 평가액을 언제든 다시 계산할 수 있다.
create table public.nav_points (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  equity numeric not null,
  units numeric not null,
  nav numeric not null,
  cause text not null,
  batch_id uuid not null,
  cash_flow_id bigint not null,
  trade_id bigint not null,
  price_id bigint not null,
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index nav_points_user on public.nav_points (user_id, id desc);

create table public.drawdown_reviews (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  body text not null,
  nav numeric not null,
  peak numeric not null,
  created_at timestamptz not null default now()
);
create index drawdown_reviews_user on public.drawdown_reviews (user_id);

-- 입력 확인 ---------------------------------------------------------------

create function public._pos(p_from jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v numeric := public._num(p_from, p_key);
begin
  if v <= 0 then perform public._fail('invalid_input', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;

create function public._cents(p_from jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v numeric := public._pos(p_from, p_key);
begin
  if v <> round(v, 2) then perform public._fail('invalid_input', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;

-- 빈 칸이면 null
create function public._opt(p_from jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(p_from ->> p_key, '') = '' then return null; end if;
  return public._num(p_from, p_key);
end $$;

create function public._check_date(p_date date, p_zone text, p_key text) returns date
language plpgsql stable set search_path = '' as $$
begin
  if p_date is null or p_date < date '1990-01-01' or p_date > (now() at time zone p_zone)::date then
    perform public._fail('invalid_input', jsonb_build_object('field', p_key));
  end if;
  return p_date;
end $$;

create function public._date(p_from jsonb, p_key text, p_zone text) returns date
language plpgsql stable set search_path = '' as $$
declare v date;
begin
  if coalesce(p_from ->> p_key, '') ~ '^\d{4}-\d{2}-\d{2}$' then
    begin
      v := (p_from ->> p_key)::date;
    exception when others then v := null;
    end;
  end if;
  return public._check_date(v, p_zone, p_key);
end $$;

create function public._ticker(p_ticker text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := upper(btrim(coalesce(p_ticker, '')));
begin
  if v !~ '^[A-Z][A-Z0-9.-]{0,9}$' then perform public._fail('invalid_input', '{"field":"ticker"}'); end if;
  return v;
end $$;

create function public._text(p_value text, p_key text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_value, ''), E' \t\r\n');
begin
  if length(v) not between 1 and 5000 then perform public._fail('invalid_input', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;

create function public._request(p_request_id uuid) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_request_id is null then perform public._fail('invalid_input', '{"field":"request_id"}'); end if;
end $$;

-- 계산 --------------------------------------------------------------------

-- 번호를 주면 그 기록까지만 센다. 회사 행을 잠그고 쓰므로 번호 순서가 곧 기록한 순서다.
create function public._cash(p_user uuid, p_flow_id bigint default null, p_trade_id bigint default null) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((select sum(case kind when 'withdrawal' then -usd_amount else usd_amount end)
                   from public.cash_flows where user_id = p_user and canceled_at is null and (p_flow_id is null or id <= p_flow_id)), 0)
       + coalesce((select sum(case kind when 'buy' then -round(quantity * price, 2) when 'sell' then round(quantity * price, 2) else 0 end - fee - tax)
                   from public.trades where user_id = p_user and canceled_at is null and (p_trade_id is null or id <= p_trade_id)), 0)
$$;

create function public._held(p_user uuid, p_ticker text) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(case kind when 'sell' then -quantity else quantity end), 0)
  from public.trades where user_id = p_user and ticker = p_ticker and canceled_at is null
$$;

-- 평균 단가는 이동평균이다. 수수료는 넣지 않는다.
create function public._positions(p_user uuid)
returns table (ticker text, quantity numeric, avg_cost numeric, price numeric, price_date date, value numeric)
language plpgsql stable set search_path = '' as $$
declare
  t record;
  v_ticker text;
  v_qty numeric := 0;
  v_cost numeric := 0;
begin
  for v_ticker in
    select x.ticker from public.trades x where x.user_id = p_user and x.canceled_at is null
    group by x.ticker having sum(case x.kind when 'sell' then -x.quantity else x.quantity end) > 0 order by x.ticker
  loop
    v_qty := 0; v_cost := 0;
    for t in
      select x.kind, x.quantity as q, x.price as p from public.trades x
      where x.user_id = p_user and x.ticker = v_ticker and x.canceled_at is null
      order by x.trade_date, x.kind = 'sell' and not exists (
        select 1 from public.trades y where y.user_id = p_user and y.ticker = v_ticker and y.kind = 'split'
          and y.canceled_at is null and y.trade_date = x.trade_date), x.id
    loop
      if t.kind = 'sell' then
        v_cost := case when v_qty > t.q then v_cost * (v_qty - t.q) / v_qty else 0 end;
        v_qty := v_qty - t.q;
      else
        v_qty := v_qty + t.q;
        v_cost := v_cost + t.q * t.p;
      end if;
    end loop;
    ticker := v_ticker;
    quantity := v_qty;
    avg_cost := round(v_cost / v_qty, 6);
    select l.price, l.price_date into price, price_date from public.prices l
    where l.user_id = p_user and l.ticker = v_ticker and l.voided_at is null
    order by l.price_date desc, l.id desc limit 1;
    value := round(v_qty * price, 2);
    return next;
  end loop;
end $$;

create function public._equity(p_user uuid, p_flow_id bigint default null, p_trade_id bigint default null, p_price_id bigint default null)
returns numeric language sql stable set search_path = '' as $$
  select public._cash(p_user, p_flow_id, p_trade_id) + coalesce(sum(round(h.qty * (
    select l.price from public.prices l where l.user_id = p_user and l.ticker = h.ticker and l.voided_at is null
      and (p_price_id is null or l.id <= p_price_id) order by l.price_date desc, l.id desc limit 1), 2)), 0)
  from (select ticker, sum(case kind when 'sell' then -quantity else quantity end) as qty from public.trades
        where user_id = p_user and canceled_at is null and (p_trade_id is null or id <= p_trade_id) group by ticker) h
  where h.qty > 0
$$;

create function public._units(p_user uuid, p_flow_id bigint default null, p_trade_id bigint default null) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((select sum(units_delta) from public.cash_flows
                   where user_id = p_user and canceled_at is null and (p_flow_id is null or id <= p_flow_id)), 0)
       + coalesce((select sum(units_delta) from public.trades
                   where user_id = p_user and canceled_at is null and (p_trade_id is null or id <= p_trade_id)), 0)
$$;

create function public._last_nav(p_user uuid) returns numeric
language sql stable set search_path = '' as $$
  select nav from public.nav_points where user_id = p_user and voided_at is null order by id desc limit 1
$$;

-- 외부 자금이 들어오거나 나갈 때 바뀌는 좌수. 평가액과 좌수는 자금을 반영하기 전 값이다.
create function public._units_for(p_equity numeric, p_units numeric, p_amount numeric, p_last_nav numeric) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_equity + p_amount = 0 then -p_units
    when p_equity > 0 and p_units > 0 then p_amount * p_units / p_equity
    else (p_equity + p_amount) / coalesce(nullif(p_last_nav, 0), 1000) - p_units
  end
$$;

create function public._add_nav_point(p_user uuid, p_cause text, p_batch uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_equity numeric := public._equity(p_user);
  v_units numeric := public._units(p_user);
begin
  -- 자산을 모두 빼면 기준가를 새로 매기지 않고 마지막 값을 이어 쓴다.
  insert into public.nav_points (user_id, equity, units, nav, cause, batch_id, cash_flow_id, trade_id, price_id)
  values (p_user, v_equity, v_units,
    case when v_units > 0 then round(v_equity / v_units, 10) else coalesce(public._last_nav(p_user), 1000) end, p_cause, p_batch,
    coalesce((select max(id) from public.cash_flows where user_id = p_user), 0),
    coalesce((select max(id) from public.trades where user_id = p_user), 0),
    coalesce((select max(id) from public.prices where user_id = p_user), 0));
end $$;

-- 지난 기록을 취소하거나 고친 뒤 부른다. p_from부터 좌수와 기준가를 기록한 순서대로 다시 계산해,
-- 처음부터 맞게 입력한 것과 같은 결과로 만든다. 중간에 돈이나 주식이 모자라지면 거절한다.
create function public._rebuild_nav(p_user uuid, p_from bigint) returns void
language plpgsql set search_path = '' as $$
declare
  n public.nav_points;
  f record;
  v_flow bigint := 0; v_trade bigint := 0; v_price bigint := 0; -- 바로 앞 시점
  v_nav numeric; v_equity numeric; v_units numeric; v_delta numeric;
begin
  select cash_flow_id, trade_id, price_id, nav into v_flow, v_trade, v_price, v_nav
  from public.nav_points where user_id = p_user and voided_at is null and id < p_from order by id desc limit 1;

  for n in select * from public.nav_points where user_id = p_user and voided_at is null and id >= p_from order by id loop
    v_equity := public._equity(p_user, coalesce(v_flow, 0), coalesce(v_trade, 0), coalesce(v_price, 0));
    v_units := public._units(p_user, coalesce(v_flow, 0), coalesce(v_trade, 0));
    for f in
      select 'flow' as source, c.id, case c.kind when 'withdrawal' then -c.usd_amount else c.usd_amount end as amount,
             c.kind = 'dividend' as earned
      from public.cash_flows c where c.user_id = p_user and c.request_id = n.batch_id and c.canceled_at is null
      union all
      select 'trade', t.id, round(t.quantity * l.price, 2), false
      from public.trades t join public.prices l on l.user_id = p_user and l.batch_id = t.request_id and l.ticker = t.ticker
      where t.user_id = p_user and t.request_id = n.batch_id and t.kind = 'inherited' and t.canceled_at is null
      order by 1, 2
    loop
      v_delta := case when f.earned and v_units > 0 then 0 else public._units_for(v_equity, v_units, f.amount, v_nav) end;
      if f.source = 'flow' then update public.cash_flows set units_delta = v_delta where id = f.id;
      else update public.trades set units_delta = v_delta where id = f.id;
      end if;
      v_equity := v_equity + f.amount;
      v_units := v_units + v_delta;
    end loop;

    if public._cash(p_user, n.cash_flow_id, n.trade_id) < 0 then perform public._fail('insufficient_cash'); end if;
    if exists (select 1 from public.trades where user_id = p_user and canceled_at is null and id <= n.trade_id
               group by ticker having sum(case kind when 'sell' then -quantity else quantity end) < 0) then
      perform public._fail('insufficient_shares');
    end if;
    v_equity := public._equity(p_user, n.cash_flow_id, n.trade_id, n.price_id);
    v_units := public._units(p_user, n.cash_flow_id, n.trade_id);
    if v_units <= 0 and v_equity > 0 then perform public._fail('has_later_records'); end if;
    v_nav := case when v_units > 0 then round(v_equity / v_units, 10) else coalesce(v_nav, 1000) end;
    update public.nav_points set equity = v_equity, units = v_units, nav = v_nav where id = n.id;
    v_flow := n.cash_flow_id; v_trade := n.trade_id; v_price := n.price_id;
  end loop;

  -- 점검서의 기준이 된 기록이 사라졌으면 그 바로 앞 기록을 기준으로 삼는다.
  update public.companies set peak_from_id = coalesce((select max(id) from public.nav_points
    where user_id = p_user and voided_at is null and id <= peak_from_id), 0) where user_id = p_user and peak_from_id > 0;
end $$;

create function public._status(p_user uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_rules public.rule_sets := public.current_rules(p_user);
  v_cash numeric := public._cash(p_user);
  v_equity numeric := public._equity(p_user);
  v_nav numeric; v_peak numeric; v_all numeric; v_drawdown numeric;
  v_fx public.fx_rates;
  v_positions jsonb;
begin
  v_nav := public._last_nav(p_user);
  select max(n.nav) filter (where n.id >= c.peak_from_id), max(n.nav) into v_peak, v_all
  from public.nav_points n join public.companies c using (user_id) where n.user_id = p_user and n.voided_at is null;
  v_drawdown := coalesce(round((1 - v_nav / nullif(v_peak, 0)) * 100, 2), 0.00);
  select * into v_fx from public.fx_rates f where f.user_id = p_user order by f.rate_date desc, f.id desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ticker', p.ticker, 'quantity', trim_scale(p.quantity)::text, 'avg_cost', trim_scale(p.avg_cost)::text,
    'price', trim_scale(p.price)::text, 'price_date', p.price_date,
    'price_stale', (now() at time zone 'America/New_York')::date - p.price_date > v_rules.price_valid_days,
    'value', p.value::text, 'weight_pct', round(p.value * 100 / nullif(v_equity, 0), 2)::text,
    'over_limit', p.value * 100 > v_equity * v_rules.max_position_pct
  ) order by p.value desc, p.ticker), '[]') into v_positions from public._positions(p_user) p;

  return jsonb_build_object(
    'cash', round(v_cash, 2)::text, 'equity', round(v_equity, 2)::text,
    'equity_krw', round(v_equity * v_fx.krw_per_usd)::text, 'fx_rate', trim_scale(v_fx.krw_per_usd)::text, 'fx_date', v_fx.rate_date,
    'nav', round(v_nav, 6)::text, 'peak', round(v_peak, 6)::text, 'all_time_peak', round(v_all, 6)::text,
    'drawdown_pct', v_drawdown::text, 'buy_blocked', v_equity > 0 and v_drawdown >= v_rules.drawdown_pct,
    'positions', v_positions);
end $$;

-- 공개 함수 ---------------------------------------------------------------

create function public.company_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public._user();
begin
  if not exists (select 1 from public.companies where user_id = v_user) then perform public._fail('no_company'); end if;
  return public._status(v_user);
end $$;

create function public.record_cash_flow(p_flow jsonb, p_request_id uuid) returns public.cash_flows
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_kind text := p_flow ->> 'kind';
  v_amount numeric := public._cents(p_flow, 'usd_amount');
  v_signed numeric;
  v_units numeric := 0;
  r public.cash_flows;
begin
  perform public._request(p_request_id);
  select * into r from public.cash_flows where user_id = v_user and request_id = p_request_id;
  if found then return r; end if;
  if v_kind is null or v_kind not in ('deposit', 'withdrawal', 'dividend') then
    perform public._fail('invalid_input', '{"field":"kind"}');
  end if;
  v_signed := case v_kind when 'withdrawal' then -v_amount else v_amount end;
  if public._cash(v_user) + v_signed < 0 then
    perform public._fail('insufficient_cash', jsonb_build_object('available', public._cash(v_user)::text));
  end if;
  if v_kind <> 'dividend' or public._units(v_user) <= 0 then
    v_units := public._units_for(public._equity(v_user), public._units(v_user), v_signed, public._last_nav(v_user));
  end if;

  insert into public.cash_flows (user_id, kind, usd_amount, krw_amount, fx_rate, fee_usd, occurred_on, units_delta, request_id)
  values (v_user, v_kind, v_amount, public._opt(p_flow, 'krw_amount'), public._opt(p_flow, 'fx_rate'),
          public._opt(p_flow, 'fee_usd'), public._date(p_flow, 'occurred_on', 'Asia/Seoul'), v_units, p_request_id)
  returning * into r;
  perform public._add_nav_point(v_user, v_kind, p_request_id);
  return r;
end $$;

create function public.cancel_cash_flow(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
  v_request uuid;
  v_point bigint;
begin
  update public.cash_flows set canceled_at = now(), cancel_reason = v_reason
  where id = p_id and user_id = v_user and canceled_at is null returning request_id into v_request;
  if not found then perform public._fail('wrong_status'); end if;
  update public.nav_points set voided_at = now() where user_id = v_user and batch_id = v_request returning id into v_point;
  perform public._rebuild_nav(v_user, v_point);
end $$;

-- 금액 오타를 고친다. 이미 쓴 돈의 입금은 취소할 수 없어서 따로 둔다.
create function public.correct_cash_flow(p_id bigint, p_amount numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
  v_amount numeric := public._cents(jsonb_build_object('usd_amount', p_amount::text), 'usd_amount');
  v_request uuid;
begin
  update public.cash_flows set
    corrections = corrections || jsonb_build_object('usd_amount', usd_amount::text, 'reason', v_reason, 'corrected_at', now()),
    fx_rate = case when krw_amount is null then fx_rate else round(krw_amount / v_amount, 4) end,
    usd_amount = v_amount
  where id = p_id and user_id = v_user and canceled_at is null returning request_id into v_request;
  if not found then perform public._fail('wrong_status'); end if;
  perform public._rebuild_nav(v_user, (select id from public.nav_points where user_id = v_user and batch_id = v_request));
end $$;

create function public.record_prices(p_prices jsonb, p_price_date date, p_request_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_date date := public._check_date(p_price_date, 'America/New_York', 'price_date');
  v_item jsonb;
begin
  perform public._request(p_request_id);
  if exists (select 1 from public.prices where user_id = v_user and batch_id = p_request_id) then return; end if;
  if jsonb_typeof(p_prices) is distinct from 'array' or jsonb_array_length(p_prices) not between 1 and 200 then
    perform public._fail('invalid_input', '{"field":"prices"}');
  end if;
  for v_item in select * from jsonb_array_elements(p_prices) loop
    insert into public.prices (user_id, ticker, price, price_date, batch_id)
    values (v_user, public._ticker(v_item ->> 'ticker'), public._pos(v_item, 'price'), v_date, p_request_id);
  end loop;
  perform public._add_nav_point(v_user, 'prices', p_request_id);
end $$;

create function public.void_prices(p_batch uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
  v_point bigint;
begin
  update public.nav_points set voided_at = now()
  where user_id = v_user and batch_id = p_batch and cause = 'prices' and voided_at is null returning id into v_point;
  if not found then perform public._fail('wrong_status'); end if;
  update public.prices set voided_at = now(), void_reason = v_reason where user_id = v_user and batch_id = p_batch;
  perform public._rebuild_nav(v_user, v_point);
end $$;

create function public.record_fx_rate(p_rate numeric, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public._lock_company();
begin
  insert into public.fx_rates (user_id, krw_per_usd, rate_date)
  values (v_user, public._pos(jsonb_build_object('rate', p_rate::text), 'rate'), public._check_date(p_date, 'Asia/Seoul', 'date'));
end $$;

create function public.file_drawdown_review(p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_body text := public._text(p_body, 'body');
  v_status jsonb := public._status(v_user);
begin
  if not (v_status ->> 'buy_blocked')::boolean then perform public._fail('wrong_status'); end if;
  insert into public.drawdown_reviews (user_id, body, nav, peak)
  values (v_user, v_body, (v_status ->> 'nav')::numeric, (v_status ->> 'peak')::numeric);
  update public.companies set peak_from_id =
    (select max(id) from public.nav_points where user_id = v_user and voided_at is null) where user_id = v_user;
end $$;
