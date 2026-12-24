-- 회사 키우기: 건물 목표, 복기, 재발 방지책, 월 결산.
-- 점수는 한 달 100점이 끝이고 매매 횟수, 수익률, 입금액은 넣지 않는다. 한 번 얻은 것은 줄지 않는다.

create table public.growth (
  user_id uuid primary key references public.companies (user_id) on delete cascade,
  goal_office numeric not null,
  goal_floor numeric not null,
  goal_hq numeric not null,
  -- 0 원룸, 1 사무실, 2 한 층, 3 사옥
  building integer not null default 0 check (building between 0 and 3),
  garden jsonb not null default '{"cat":"none","decor":[]}',
  created_at timestamptz not null default now()
);

create table public.trade_reviews (
  trade_id bigint primary key references public.trades (id) on delete cascade,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  -- 산 근거가 맞았는지
  premise text not null check (premise in ('yes', 'partly', 'no')),
  followed_plan boolean not null,
  tag text not null check (tag in ('weak_reason', 'sold_early', 'sold_late', 'too_big', 'reacted_to_news', 'as_planned')),
  lesson text not null,
  created_at timestamptz not null default now()
);
create index trade_reviews_user on public.trade_reviews (user_id);

create table public.accident_followups (
  trade_id bigint primary key references public.trades (id) on delete cascade,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  prevention text not null,
  created_at timestamptz not null default now()
);
create index accident_followups_user on public.accident_followups (user_id);

-- 승진 하나로 방 하나를 연다. source_key가 같은 승진은 한 번만 생긴다.
create table public.promotions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  source text not null check (source in ('first_closing', 'board')),
  source_key text not null,
  room_id text,
  earned_at timestamptz not null default now(),
  opened_at timestamptz,
  unique (user_id, source_key),
  unique (user_id, room_id)
);

create table public.month_closings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  month date not null,
  points_close integer not null,
  points_review integer not null,
  points_accident integer not null,
  equity numeric not null,
  cash numeric not null,
  net_deposits numeric not null,
  nav numeric not null,
  building integer not null,
  -- 증권사 화면에서 옮겨 적은 잔고 그대로
  broker jsonb not null,
  mismatch_note text,
  note text not null,
  -- 이 번호까지의 매매를 이 결산에서 다뤘다. 뒤에 적은 것은 다음 결산으로 넘어간다.
  last_trade_id bigint not null,
  closed_at timestamptz not null,
  unique (user_id, month)
);

-- 계산 --------------------------------------------------------------------

-- 넣은 돈. 승계 종목은 등록할 때의 평가액으로 넣은 것과 같고, 배당은 운용 성과다.
create function public._net_deposits(p_user uuid) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((select sum(case kind when 'deposit' then usd_amount when 'withdrawal' then -usd_amount else 0 end)
                   from public.cash_flows where user_id = p_user and canceled_at is null), 0)
       + coalesce((select sum(round(t.quantity * l.price, 2)) from public.trades t
                   join public.prices l on l.user_id = p_user and l.batch_id = t.request_id and l.ticker = t.ticker
                   where t.user_id = p_user and t.kind = 'inherited' and t.canceled_at is null), 0)
$$;

-- 지금 결산할 수 있는 달(서울 기준 지난달의 1일). 없으면 null
create function public._closable_month(p_user uuid, p_now timestamptz) returns date
language sql stable set search_path = '' as $$
  select m.month from (select (date_trunc('month', p_now at time zone 'Asia/Seoul') - interval '1 month')::date as month) m
  join public.companies c on c.user_id = p_user
  where m.month >= date_trunc('month', c.founded_at at time zone 'Asia/Seoul')::date
    and not exists (select 1 from public.month_closings x where x.user_id = p_user and x.month = m.month)
$$;

create function public._closed_until(p_user uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(max(last_trade_id), 0) from public.month_closings where user_id = p_user
$$;

create function public._to_review(p_user uuid) returns setof bigint
language sql stable set search_path = '' as $$
  select t.id from public.trades t
  where t.user_id = p_user and t.kind = 'sell' and t.canceled_at is null and t.id > public._closed_until(p_user)
    and not exists (select 1 from public.trade_reviews r where r.trade_id = t.id)
  order by t.id
$$;

create function public._to_follow_up(p_user uuid) returns setof bigint
language sql stable set search_path = '' as $$
  select t.id from public.trades t
  where t.user_id = p_user and cardinality(t.accident_codes) > 0 and t.canceled_at is null and t.id > public._closed_until(p_user)
    and not exists (select 1 from public.accident_followups f where f.trade_id = t.id)
  order by t.id
$$;

create function public._own_trade(p_user uuid, p_id bigint) returns public.trades
language plpgsql stable set search_path = '' as $$
declare t public.trades;
begin
  select * into t from public.trades where id = p_id and user_id = p_user and canceled_at is null;
  if not found then perform public._fail('invalid_input', '{"field":"trade"}'); end if;
  return t;
end $$;

-- 증권사 잔고와 앱 기록의 차이. 같으면 빈 배열이다.
create function public._mismatches(p_user uuid, p_input jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_cash numeric := public._num(p_input, 'cash');
  v_app numeric := round(public._cash(p_user), 2);
  v_result jsonb := '[]';
  v_seen text[] := '{}';
  h jsonb;
  v_ticker text;
begin
  if v_cash <> round(v_cash, 2) then perform public._fail('invalid_input', '{"field":"cash"}'); end if;
  if jsonb_typeof(p_input -> 'holdings') is distinct from 'array' or jsonb_array_length(p_input -> 'holdings') > 200 then
    perform public._fail('invalid_input', '{"field":"holdings"}');
  end if;
  if v_cash <> v_app then
    v_result := v_result || jsonb_build_object('item', 'cash', 'app', v_app::text, 'broker', v_cash::text);
  end if;
  for h in select * from jsonb_array_elements(p_input -> 'holdings') loop
    v_ticker := public._ticker(h ->> 'ticker');
    if v_ticker = any (v_seen) then perform public._fail('invalid_input', jsonb_build_object('field', 'ticker', 'ticker', v_ticker)); end if;
    v_seen := v_seen || v_ticker;
    if public._num(h, 'quantity') <> public._held(p_user, v_ticker) then
      v_result := v_result || jsonb_build_object('item', v_ticker, 'app', trim_scale(public._held(p_user, v_ticker))::text,
        'broker', trim_scale(public._num(h, 'quantity'))::text);
    end if;
  end loop;
  return v_result || coalesce((select jsonb_agg(jsonb_build_object('item', x.ticker, 'app', trim_scale(x.quantity)::text, 'broker', '0'))
    from public._positions(p_user) x where x.ticker <> all (v_seen)), '[]');
end $$;

create function public._close_month(p_user uuid, p_month date, p_input jsonb, p_now timestamptz) returns public.month_closings
language plpgsql set search_path = '' as $$
declare
  g public.growth;
  c public.month_closings;
  v_stale jsonb;
  v_diff jsonb;
  v_note text;
  v_reason text;
  v_equity numeric;
begin
  -- 다른 기기에서 먼저 마쳤으면 그 결산을 그대로 돌려준다.
  select * into c from public.month_closings where user_id = p_user and month = p_month;
  if found then return c; end if;
  if p_month is null or p_month is distinct from public._closable_month(p_user, p_now) then perform public._fail('closing_window'); end if;
  select * into g from public.growth where user_id = p_user;
  if not found then perform public._fail('goals_required'); end if;

  select jsonb_agg(x.ticker) into v_stale from public._positions(p_user) x
  where (p_now at time zone 'America/New_York')::date - x.price_date > (public.current_rules(p_user)).price_valid_days;
  if v_stale is not null then perform public._fail('stale_price', jsonb_build_object('tickers', v_stale)); end if;

  v_diff := public._mismatches(p_user, p_input);
  if v_diff <> '[]' then
    if public._blank(p_input, 'mismatch_note') then
      perform public._fail('incomplete', jsonb_build_object('fields', '["mismatch_note"]'::jsonb, 'mismatches', v_diff));
    end if;
    v_reason := public._text(p_input ->> 'mismatch_note', 'mismatch_note');
  end if;
  v_note := public._text(p_input ->> 'note', 'note');

  v_equity := public._equity(p_user);
  update public.growth set building = greatest(building,
    (v_equity >= goal_office)::int + (v_equity >= goal_floor)::int + (v_equity >= goal_hq)::int)
  where user_id = p_user returning * into g;

  insert into public.month_closings (user_id, month, points_close, points_review, points_accident, equity, cash, net_deposits, nav,
                                     building, broker, mismatch_note, note, last_trade_id, closed_at)
  values (p_user, p_month, 40,
    case when exists (select 1 from public._to_review(p_user)) then 0 else 30 end,
    case when exists (select 1 from public._to_follow_up(p_user)) then 0 else 30 end,
    round(v_equity, 2), round(public._cash(p_user), 2), public._net_deposits(p_user), coalesce(public._last_nav(p_user), 1000),
    g.building, jsonb_build_object('cash', p_input ->> 'cash', 'holdings', p_input -> 'holdings'), v_reason, v_note,
    greatest(public._closed_until(p_user), coalesce((select max(id) from public.trades where user_id = p_user), 0)), p_now)
  returning * into c;

  -- 첫 보상까지 몇 달씩 기다리지 않도록 첫 결산은 이사회 없이 승진한다.
  insert into public.promotions (user_id, source, source_key, earned_at) values (p_user, 'first_closing', 'first_closing', p_now)
  on conflict do nothing;
  return c;
end $$;

-- 공개 함수 ---------------------------------------------------------------

create function public.set_building_goals(p_goals jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v numeric[] := array[public._cents(p_goals, 'office'), public._cents(p_goals, 'floor'), public._cents(p_goals, 'hq')];
  v_equity numeric := public._equity(v_user);
  g public.growth;
  v_old numeric[];
begin
  select * into g from public.growth where user_id = v_user;
  if found and not public.is_rule_window(now()) then perform public._fail('rules_window_closed'); end if;
  if v[1] >= v[2] or v[2] >= v[3] then perform public._fail('goals_order'); end if;
  v_old := array[g.goal_office, g.goal_floor, g.goal_hq];
  for i in 1..3 loop
    if i <= coalesce(g.building, 0) then
      if v[i] <> v_old[i] then perform public._fail('goals_order'); end if;
    elsif v[i] <= v_equity then
      perform public._fail('goals_order');
    end if;
  end loop;
  insert into public.growth (user_id, goal_office, goal_floor, goal_hq) values (v_user, v[1], v[2], v[3])
  on conflict (user_id) do update set goal_office = excluded.goal_office, goal_floor = excluded.goal_floor, goal_hq = excluded.goal_hq;
end $$;

create function public.save_trade_review(p_trade_id bigint, p_review jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  t public.trades := public._own_trade(v_user, p_trade_id);
  v_lesson text := public._text(p_review ->> 'lesson', 'lesson');
begin
  if t.kind <> 'sell' then perform public._fail('invalid_input', '{"field":"trade"}'); end if;
  if coalesce(p_review ->> 'premise', '') not in ('yes', 'partly', 'no') then perform public._fail('invalid_input', '{"field":"premise"}'); end if;
  if jsonb_typeof(p_review -> 'followed_plan') is distinct from 'boolean' then perform public._fail('invalid_input', '{"field":"followed_plan"}'); end if;
  if coalesce(p_review ->> 'tag', '') not in ('weak_reason', 'sold_early', 'sold_late', 'too_big', 'reacted_to_news', 'as_planned') then
    perform public._fail('invalid_input', '{"field":"tag"}');
  end if;
  insert into public.trade_reviews (trade_id, user_id, premise, followed_plan, tag, lesson)
  values (t.id, v_user, p_review ->> 'premise', (p_review ->> 'followed_plan')::boolean, p_review ->> 'tag', v_lesson)
  on conflict (trade_id) do update set premise = excluded.premise, followed_plan = excluded.followed_plan, tag = excluded.tag, lesson = excluded.lesson;
end $$;

create function public.save_accident_followup(p_trade_id bigint, p_prevention text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  t public.trades := public._own_trade(v_user, p_trade_id);
  v_text text := public._text(p_prevention, 'prevention');
begin
  if cardinality(t.accident_codes) = 0 then perform public._fail('invalid_input', '{"field":"trade"}'); end if;
  insert into public.accident_followups (trade_id, user_id, prevention) values (t.id, v_user, v_text)
  on conflict (trade_id) do update set prevention = excluded.prevention;
end $$;

create function public.close_month(p_month date, p_input jsonb) returns public.month_closings
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public._lock_company();
begin
  return public._close_month(v_user, p_month, p_input, now());
end $$;

-- 권한: 본인 행만 읽고, 쓰기는 공개 함수로만 한다. ------------------------

do $$
declare t text;
begin
  foreach t in array array['growth', 'trade_reviews', 'accident_followups', 'promotions', 'month_closings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "본인만 읽기" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on function
  public._net_deposits(uuid), public._closable_month(uuid, timestamptz), public._closed_until(uuid), public._to_review(uuid),
  public._to_follow_up(uuid), public._own_trade(uuid, bigint), public._mismatches(uuid, jsonb),
  public._close_month(uuid, date, jsonb, timestamptz), public.set_building_goals(jsonb), public.save_trade_review(bigint, jsonb),
  public.save_accident_followup(bigint, text), public.close_month(date, jsonb)
from public, anon, authenticated;
grant execute on function
  public.set_building_goals(jsonb), public.save_trade_review(bigint, jsonb), public.save_accident_followup(bigint, text),
  public.close_month(date, jsonb)
to authenticated;
