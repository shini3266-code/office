-- 이사회와 승진, 방 열기, 편지, 정원, 성장 현황.

create table public.board_meetings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  -- 분기 첫날
  quarter date not null,
  points integer not null,
  passed boolean not null,
  max_drawdown_pct numeric not null,
  held_at timestamptz not null,
  unique (user_id, quarter)
);

create table public.letters (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  quarter date not null,
  body text not null,
  written_at timestamptz not null default now(),
  opens_at timestamptz not null,
  unique (user_id, quarter)
);

-- 계산 --------------------------------------------------------------------

create function public._quarter(p_now timestamptz) returns date
language sql immutable set search_path = '' as $$ select date_trunc('quarter', p_now at time zone 'Asia/Seoul')::date $$;

-- 지금 열 수 있는 이사회의 분기. 지난 분기의 마지막 달을 결산했고 아직 열지 않았을 때만 있다.
create function public._board_quarter(p_user uuid, p_now timestamptz) returns date
language sql stable set search_path = '' as $$
  select q.quarter from (select (public._quarter(p_now) - interval '3 months')::date as quarter) q
  where exists (select 1 from public.month_closings where user_id = p_user and month = (q.quarter + interval '2 months')::date)
    and not exists (select 1 from public.board_meetings where user_id = p_user and quarter = q.quarter)
$$;

-- 그 분기에 있었던 가장 큰 하락. 분기 전의 마지막 최고점부터 잰다.
create function public._max_drawdown(p_user uuid, p_quarter date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(max(round((1 - x.nav / nullif(x.peak, 0)) * 100, 2)), 0)
  from (select n.nav, n.created_at, max(n.nav) over (order by n.id) as peak
        from public.nav_points n where n.user_id = p_user and n.voided_at is null) x
  where (x.created_at at time zone 'Asia/Seoul')::date >= p_quarter
    and (x.created_at at time zone 'Asia/Seoul')::date < (p_quarter + interval '3 months')::date
$$;

create function public._room_open(p_user uuid, p_room text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.promotions where user_id = p_user and room_id = p_room)
$$;

create function public._hold_board(p_user uuid, p_quarter date, p_now timestamptz) returns public.board_meetings
language plpgsql set search_path = '' as $$
declare
  b public.board_meetings;
  v_points integer;
begin
  select * into b from public.board_meetings where user_id = p_user and quarter = p_quarter;
  if found then return b; end if;
  if p_quarter is null or p_quarter is distinct from public._board_quarter(p_user, p_now) then perform public._fail('board_not_ready'); end if;

  select coalesce(sum(points_close + points_review + points_accident), 0) into v_points from public.month_closings
  where user_id = p_user and month >= p_quarter and month < (p_quarter + interval '3 months')::date;
  insert into public.board_meetings (user_id, quarter, points, passed, max_drawdown_pct, held_at)
  values (p_user, p_quarter, v_points, v_points >= 240, public._max_drawdown(p_user, p_quarter), p_now) returning * into b;
  -- 빈 방이 다섯 개라 승진도 다섯 번이 끝이다.
  if b.passed and (select count(*) from public.promotions where user_id = p_user) < 5 then
    insert into public.promotions (user_id, source, source_key, earned_at) values (p_user, 'board', p_quarter::text, p_now);
  end if;
  return b;
end $$;

create function public._growth_status(p_user uuid, p_now timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  g public.growth;
  v_equity numeric := round(public._equity(p_user), 2);
begin
  select * into g from public.growth where user_id = p_user;
  return jsonb_build_object(
    'goals', case when g.user_id is not null then jsonb_build_object('office', trim_scale(g.goal_office)::text,
      'floor', trim_scale(g.goal_floor)::text, 'hq', trim_scale(g.goal_hq)::text) end,
    'suggested_goals', case when g.user_id is null and v_equity > 0 then jsonb_build_object('office', round(v_equity * 2, 2)::text,
      'floor', round(v_equity * 5, 2)::text, 'hq', round(v_equity * 10, 2)::text) end,
    'can_change_goals', g.user_id is null or public.is_rule_window(p_now),
    'building', coalesce(g.building, 0),
    'garden', coalesce(g.garden, '{"cat":"none","decor":[]}'),
    'equity', v_equity::text,
    'net_deposits', round(public._net_deposits(p_user), 2)::text,
    'closable_month', public._closable_month(p_user, p_now),
    'to_review', (select coalesce(jsonb_agg(x), '[]') from public._to_review(p_user) x),
    'to_follow_up', (select coalesce(jsonb_agg(x), '[]') from public._to_follow_up(p_user) x),
    'board_quarter', public._board_quarter(p_user, p_now),
    'rank', (select count(*) from public.promotions where user_id = p_user),
    'open_promotion_id', (select min(id) from public.promotions where user_id = p_user and room_id is null),
    'rooms', (select coalesce(jsonb_agg(room_id order by opened_at, id), '[]') from public.promotions where user_id = p_user and room_id is not null));
end $$;

-- 공개 함수 ---------------------------------------------------------------

create function public.growth_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public._user();
begin
  if not exists (select 1 from public.companies where user_id = v_user) then perform public._fail('no_company'); end if;
  return public._growth_status(v_user, now());
end $$;

create function public.hold_board(p_quarter date) returns public.board_meetings
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public._lock_company();
begin
  return public._hold_board(v_user, p_quarter, now());
end $$;

create function public.open_room(p_promotion_id bigint, p_room text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.promotions;
begin
  select * into p from public.promotions where id = p_promotion_id and user_id = v_user;
  if not found then perform public._fail('invalid_input', '{"field":"room"}'); end if;
  if p.room_id is not null then perform public._fail('wrong_status'); end if;
  if coalesce(p_room, '') not in ('brand', 'strategy2', 'reels', 'carousel', 'partner') or public._room_open(v_user, p_room) then
    perform public._fail('invalid_input', '{"field":"room"}');
  end if;
  update public.promotions set room_id = p_room, opened_at = now() where id = p.id;
end $$;

create function public.write_letter(p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_body text := public._text(p_body, 'body');
begin
  if not public._room_open(v_user, 'carousel') then perform public._fail('room_locked'); end if;
  insert into public.letters (user_id, quarter, body, opens_at) values (v_user, public._quarter(now()), v_body, now() + interval '1 year')
  on conflict (user_id, quarter) do nothing;
  if not found then perform public._fail('wrong_status'); end if;
end $$;

create function public.save_garden(p_garden jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_decor jsonb := p_garden -> 'decor';
begin
  if not public._room_open(v_user, 'partner') then perform public._fail('room_locked'); end if;
  if coalesce(p_garden ->> 'cat', '') not in ('none', 'cheese', 'black', 'calico') or jsonb_typeof(v_decor) is distinct from 'array'
     or not v_decor <@ '["tree", "bench", "light", "pond"]' then
    perform public._fail('invalid_input', '{"field":"garden"}');
  end if;
  if (select count(*) <> count(distinct d) from jsonb_array_elements(v_decor) d) then perform public._fail('invalid_input', '{"field":"garden"}'); end if;
  update public.growth set garden = jsonb_build_object('cat', p_garden ->> 'cat', 'decor', v_decor) where user_id = v_user;
end $$;

-- 권한 --------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['board_meetings', 'letters'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "본인만 읽기" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on function
  public._quarter(timestamptz), public._board_quarter(uuid, timestamptz), public._max_drawdown(uuid, date), public._room_open(uuid, text),
  public._hold_board(uuid, date, timestamptz), public._growth_status(uuid, timestamptz), public.growth_status(), public.hold_board(date),
  public.open_room(bigint, text), public.write_letter(text), public.save_garden(jsonb)
from public, anon, authenticated;
grant execute on function
  public.growth_status(), public.hold_board(date), public.open_room(bigint, text), public.write_letter(text), public.save_garden(jsonb)
to authenticated;
