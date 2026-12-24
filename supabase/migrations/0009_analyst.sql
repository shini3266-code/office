-- 애널리스트 자료 조사. 심사역과 같은 출입증으로 analyst_inbox와 analyst_file 두 함수를 부른다.

create table public.research_requests (
  id uuid primary key, -- 화면이 만든 번호. 두 번 눌러도 한 건이다
  user_id uuid not null references public.companies (user_id) on delete cascade,
  ticker text not null,
  company_name text not null,
  question text not null default '',
  created_at timestamptz not null default now(),
  canceled_at timestamptz,
  report jsonb,
  reported_at timestamptz,
  check ((report is null) = (reported_at is null)),
  check (report is null or canceled_at is null)
);
-- 기다리는 의뢰는 종목마다 하나
create unique index on public.research_requests (user_id, ticker) where report is null and canceled_at is null;
create index on public.research_requests (user_id, reported_at);

alter table public.reviewer_passes add column analyst_seen_at timestamptz;

-- 지금 더 쓸 수 있는 건수. 저장된 자료만 세고 한국 시각으로 달과 날을 가른다. 심사역의 한도와 따로 센다.
create function public._analyst_quota(p_user uuid, p_now timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'month', greatest(10 - count(*), 0),
    'today', greatest(2 - count(*) filter (where (r.reported_at at time zone 'Asia/Seoul')::date = (p_now at time zone 'Asia/Seoul')::date), 0))
  from public.research_requests r
  where r.user_id = p_user
    and date_trunc('month', r.reported_at at time zone 'Asia/Seoul') = date_trunc('month', p_now at time zone 'Asia/Seoul')
$$;

create function public._is_date(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  return p ~ '^\d{4}-\d{2}-\d{2}$' and p::date is not null;
exception when others then
  return false;
end $$;

-- 사실마다 1~5개. https 주소만 받는다.
create function public._sources_ok(p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare s jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p) not between 1 and 5 then return false; end if;
  for s in select value from jsonb_array_elements(p) loop
    if public._has_keys(s, array['opened', 'title', 'url']) is not true then return false; end if;
    if not (public._short(s, 'title', 200) and public._short(s, 'url', 1000) and s ->> 'url' ~ '^https://[^\s<>"]+$'
      and jsonb_typeof(s -> 'opened') = 'boolean') then return false; end if;
  end loop;
  return true;
end $$;

-- 칸마다 정해진 모양의 줄만 받는다. 비운 칸이 있으면 찾지 못한 것을 적어야 한다.
create function public._report_ok(p jsonb, p_question text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  f record;
  x jsonb;
begin
  if public._has_keys(p, array['answer', 'business', 'events', 'missing', 'numbers', 'risks']) is not true then return false; end if;
  for f in select * from (values
    ('business', 3, array['sources', 'text']),
    ('numbers', 20, array['label', 'period', 'sources', 'value']),
    ('events', 6, array['date', 'sources', 'text']),
    ('risks', 5, array['sources', 'text']),
    ('answer', 4, array['sources', 'text']),
    ('missing', 6, null)) v (name, most, keys)
  loop
    if jsonb_typeof(p -> f.name) <> 'array' then return false; end if;
    if jsonb_array_length(p -> f.name) > f.most then return false; end if;
    for x in select value from jsonb_array_elements(p -> f.name) loop
      if f.name = 'missing' then
        if not public._short(jsonb_build_object('text', x), 'text', 300) then return false; end if;
        continue;
      end if;
      if public._has_keys(x, f.keys) is not true then return false; end if;
      if not public._sources_ok(x -> 'sources') then return false; end if;
      if f.name = 'numbers' then
        if not (public._short(x, 'label', 60) and public._short(x, 'period', 60) and public._short(x, 'value', 60)) then return false; end if;
      elsif not public._short(x, 'text', 600) then return false;
      end if;
      if f.name = 'events' then
        if jsonb_typeof(x -> 'date') <> 'string' or not public._is_date(x ->> 'date') then return false; end if;
      end if;
    end loop;
  end loop;
  if p_question = '' and p -> 'answer' <> '[]' then return false; end if;
  return p -> 'missing' <> '[]' or not (p -> 'business' = '[]' or p -> 'numbers' = '[]' or p -> 'events' = '[]' or p -> 'risks' = '[]'
    or (p_question <> '' and p -> 'answer' = '[]'));
end $$;

create function public._own_request(p_user uuid, p_id uuid) returns public.research_requests
language plpgsql stable set search_path = '' as $$
declare r public.research_requests;
begin
  select * into r from public.research_requests where id = p_id and user_id = p_user;
  if not found then perform public._fail('invalid_input', '{"field":"id"}'); end if;
  return r;
end $$;

-- 대표가 부르는 함수 ---------------------------------------------------------

create function public.request_research(p_id uuid, p_ticker text, p_company_name text, p_question text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_ticker text := public._ticker(p_ticker);
  v_name text := public._text(p_company_name, 'company_name');
  v_question text := btrim(coalesce(p_question, ''), E' \t\r\n');
  v_old public.research_requests;
begin
  if p_id is null then perform public._fail('invalid_input', '{"field":"id"}'); end if;
  if length(v_name) > 200 then perform public._fail('invalid_input', '{"field":"company_name"}'); end if;
  if length(v_question) > 200 then perform public._fail('invalid_input', '{"field":"question"}'); end if;
  select * into v_old from public.research_requests where id = p_id;
  if found then
    if v_old.user_id <> v_user then perform public._fail('invalid_input', '{"field":"id"}'); end if;
    if v_old.canceled_at is not null then perform public._fail('wrong_status'); end if;
    return; -- 답을 못 받아 다시 보낸 의뢰
  end if;
  if exists (select 1 from public.research_requests where user_id = v_user and ticker = v_ticker and report is null and canceled_at is null) then
    perform public._fail('already_requested');
  end if;
  if (select count(*) from public.research_requests where user_id = v_user and report is null and canceled_at is null) >= 10 then
    perform public._fail('too_many_requests');
  end if;
  insert into public.research_requests (id, user_id, ticker, company_name, question) values (p_id, v_user, v_ticker, v_name, v_question);
end $$;

create function public.cancel_research(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  r public.research_requests := public._own_request(v_user, p_id);
begin
  if r.report is not null then perform public._fail('wrong_status'); end if;
  update public.research_requests set canceled_at = now() where id = r.id and canceled_at is null;
end $$;

create function public.analyst_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := public._user();
  v_quota jsonb := public._analyst_quota(v_user, now());
begin
  return jsonb_build_object('last_seen_at', (select analyst_seen_at from public.reviewer_passes where user_id = v_user),
    'used', 10 - (v_quota ->> 'month')::integer, 'month_limit', 10, 'remaining_today', v_quota -> 'today');
end $$;

-- 새 출입증은 심사역과 애널리스트가 함께 쓴다. 둘의 마지막 방문을 모두 비운다.
create or replace function public.issue_reviewer_pass() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.reviewer_passes (user_id, token_hash) values (v_user, public._token_hash(v_token))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_seen_at = null, analyst_seen_at = null;
  return v_token;
end $$;

-- 애널리스트 창구 ------------------------------------------------------------

create function public.analyst_inbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._reviewer();
  v_quota jsonb := public._analyst_quota(v_user, now());
  v_list jsonb;
begin
  update public.reviewer_passes set analyst_seen_at = now() where user_id = v_user;
  select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) into v_list from (
    select r.id, r.ticker, r.company_name, r.question, r.created_at
    from public.research_requests r
    where r.user_id = v_user and r.report is null and r.canceled_at is null
    order by r.created_at, r.id
    limit least((v_quota ->> 'month')::integer, (v_quota ->> 'today')::integer)
  ) x;
  return jsonb_build_object('requests', coalesce(v_list, '[]'), 'remaining_month', v_quota -> 'month', 'remaining_today', v_quota -> 'today');
end $$;

-- 저장한 시각을 돌려준다. 같은 자료를 다시 보내면 처음 저장한 시각을 돌려준다.
create function public.analyst_file(p_request uuid, p_report jsonb) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._reviewer();
  r public.research_requests;
  v_quota jsonb;
begin
  perform 1 from public.companies where user_id = v_user for update;
  r := public._own_request(v_user, p_request);
  if r.report is not null then return r.reported_at; end if;
  if r.canceled_at is not null then perform public._fail('wrong_status'); end if;
  v_quota := public._analyst_quota(v_user, now());
  if least((v_quota ->> 'month')::integer, (v_quota ->> 'today')::integer) < 1 then perform public._fail('research_limit'); end if;
  if public._report_ok(p_report, r.question) is not true then perform public._fail('invalid_input', '{"field":"report"}'); end if;
  update public.research_requests set report = p_report, reported_at = now() where id = r.id returning * into r;
  return r.reported_at;
end $$;

-- 권한 --------------------------------------------------------------------

alter table public.research_requests enable row level security;
create policy "본인만 읽기" on public.research_requests for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.research_requests from public, anon, authenticated;
grant select on public.research_requests to authenticated;

revoke all on function
  public._analyst_quota(uuid, timestamptz), public._is_date(text), public._sources_ok(jsonb), public._report_ok(jsonb, text),
  public._own_request(uuid, uuid), public.request_research(uuid, text, text, text), public.cancel_research(uuid),
  public.analyst_status(), public.issue_reviewer_pass(), public.analyst_inbox(), public.analyst_file(uuid, jsonb)
from public, anon, authenticated;
grant execute on function public.request_research(uuid, text, text, text), public.cancel_research(uuid), public.analyst_status(),
  public.issue_reviewer_pass() to authenticated;
-- 로그인 없이 부를 수 있는 함수는 심사역의 둘과 이 둘뿐이다. 모두 출입증부터 확인한다.
grant execute on function public.analyst_inbox(), public.analyst_file(uuid, jsonb) to anon;
