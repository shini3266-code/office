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

create table public.nav_points (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  equity numeric not null,
  units numeric not null,
  nav numeric not null,
  cause text not null,
  batch_id uuid,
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

create function public._cash(p_user uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((select sum(case kind when 'withdrawal' then -usd_amount else usd_amount end)
                   from public.cash_flows where user_id = p_user and canceled_at is null), 0)
       + coalesce((select sum(case kind when 'buy' then -round(quantity * price, 2) when 'sell' then round(quantity * price, 2) else 0 end - fee - tax)
                   from public.trades where user_id = p_user and canceled_at is null), 0)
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

create function public._equity(p_user uuid) returns numeric
language sql stable set search_path = '' as $$
  select public._cash(p_user) + coalesce((select sum(value) from public._positions(p_user)), 0)
$$;

create function public._units(p_user uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((select sum(units_delta) from public.cash_flows where user_id = p_user and canceled_at is null), 0)
       + coalesce((select sum(units_delta) from public.trades where user_id = p_user and canceled_at is null), 0)
$$;

-- 지금 외부 자금이 들어오거나 나갈 때 바뀌는 좌수. 자금을 반영하기 전에 부른다.
create function public._units_for(p_user uuid, p_amount numeric) returns numeric
language plpgsql stable set search_path = '' as $$
declare
  v_equity numeric := public._equity(p_user);
  v_units numeric := public._units(p_user);
  v_last numeric;
begin
  if v_equity + p_amount = 0 then return -v_units; end if;
  if v_equity > 0 and v_units > 0 then return p_amount * v_units / v_equity; end if;
  select nav into v_last from public.nav_points where user_id = p_user and voided_at is null order by id desc limit 1;
  return (v_equity + p_amount) / coalesce(nullif(v_last, 0), 1000) - v_units;
end $$;

create function public._add_nav_point(p_user uuid, p_cause text, p_batch uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_equity numeric := public._equity(p_user);
  v_units numeric := public._units(p_user);
begin
  -- 자산을 모두 빼면 기준가를 새로 매기지 않고 마지막 값을 이어 쓴다.
  if v_units <= 0 then return; end if;
  insert into public.nav_points (user_id, equity, units, nav, cause, batch_id)
  values (p_user, v_equity, v_units, round(v_equity / v_units, 10), p_cause, p_batch);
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
  select n.nav into v_nav from public.nav_points n where n.user_id = p_user and n.voided_at is null order by n.id desc limit 1;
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
  if v_kind <> 'dividend' or public._units(v_user) <= 0 then v_units := public._units_for(v_user, v_signed); end if;

  insert into public.cash_flows (user_id, kind, usd_amount, krw_amount, fx_rate, fee_usd, occurred_on, units_delta, request_id)
  values (v_user, v_kind, v_amount, public._opt(p_flow, 'krw_amount'), public._opt(p_flow, 'fx_rate'),
          public._opt(p_flow, 'fee_usd'), public._date(p_flow, 'occurred_on', 'Asia/Seoul'), v_units, p_request_id)
  returning * into r;
  perform public._add_nav_point(v_user, v_kind, null);
  return r;
end $$;

create function public.cancel_cash_flow(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
begin
  update public.cash_flows set canceled_at = now(), cancel_reason = v_reason
  where id = p_id and user_id = v_user and canceled_at is null;
  if not found then perform public._fail('wrong_status'); end if;
  if public._cash(v_user) < 0 then perform public._fail('insufficient_cash'); end if;
  if public._units(v_user) <= 0 and public._equity(v_user) > 0 then perform public._fail('has_later_records'); end if;
  perform public._add_nav_point(v_user, 'cancel', null);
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

create function public.void_last_prices(p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_reason text := public._text(p_reason, 'reason');
  v_last public.nav_points;
begin
  select * into v_last from public.nav_points where user_id = v_user and voided_at is null order by id desc limit 1;
  if v_last.cause is distinct from 'prices'
     or exists (select 1 from public.companies where user_id = v_user and peak_from_id >= v_last.id) then
    perform public._fail('has_later_records');
  end if;
  update public.prices set voided_at = now(), void_reason = v_reason where user_id = v_user and batch_id = v_last.batch_id;
  update public.nav_points set voided_at = now() where id = v_last.id;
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
