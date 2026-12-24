-- AI 반대 심사역. 예약 작업은 출입증으로 reviewer_inbox와 reviewer_file 두 함수만 부를 수 있다.

create table public.reviewer_passes (
  user_id uuid primary key references public.companies (user_id) on delete cascade,
  token_hash text not null unique, -- 원문은 저장하지 않는다
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);

create table public.ai_reviews (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  submitted_at timestamptz not null, -- 어느 제출에 대한 반론인지
  snapshot jsonb not null, -- 심사역이 읽은 글
  points jsonb not null,
  created_at timestamptz not null default now(),
  unique (proposal_id, submitted_at)
);
create index on public.ai_reviews (user_id, created_at);

create function public._token_hash(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- 요청 헤더의 출입증으로 회사를 찾는다.
create function public._reviewer() returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  select user_id into v from public.reviewer_passes
  where token_hash = public._token_hash(nullif(current_setting('request.headers', true), '')::json ->> 'x-reviewer-token');
  if v is null then perform public._fail('invalid_pass'); end if;
  return v;
end $$;

-- 지금 더 쓸 수 있는 건수. 저장된 반론만 세고 한국 시각으로 달과 날을 가른다.
create function public._reviewer_quota(p_user uuid, p_now timestamptz) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'month', greatest(10 - count(*), 0),
    'today', greatest(3 - count(*) filter (where (r.created_at at time zone 'Asia/Seoul')::date = (p_now at time zone 'Asia/Seoul')::date), 0))
  from public.ai_reviews r
  where r.user_id = p_user
    and date_trunc('month', r.created_at at time zone 'Asia/Seoul') = date_trunc('month', p_now at time zone 'Asia/Seoul')
$$;

create function public._short(p jsonb, p_key text, p_max integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p -> p_key) = 'string' and length(btrim(p ->> p_key, E' \t\r\n')) > 0 and length(p ->> p_key) <= p_max, false)
$$;

create function public._has_keys(p jsonb, p_keys text[]) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  return jsonb_typeof(p) = 'object' and (select array_agg(k order by k) from jsonb_object_keys(p) k) = p_keys;
end $$;

-- 반론은 정확히 3개이고, 정해진 칸만 있으며, 출처는 https 주소다.
create function public._check_points(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  x jsonb;
  s jsonb;
  v_ok boolean := coalesce(jsonb_typeof(p) = 'array', false);
begin
  if v_ok then v_ok := jsonb_array_length(p) = 3; end if;
  if v_ok then
    for x in select value from jsonb_array_elements(p) loop
      v_ok := v_ok and coalesce(public._has_keys(x, array['claim', 'detail', 'field', 'sources']), false);
      exit when not v_ok;
      v_ok := public._short(x, 'claim', 120) and public._short(x, 'detail', 600) and jsonb_typeof(x -> 'sources') = 'array'
        and jsonb_typeof(x -> 'field') = 'string' and x -> 'field' <@ '["reasons", "why_now", "why_price", "why_size", "bear_cases", "exit_conditions", "worst_case", "overall"]';
      exit when not v_ok;
      v_ok := jsonb_array_length(x -> 'sources') <= 5;
      exit when not v_ok;
      for s in select value from jsonb_array_elements(x -> 'sources') loop
        v_ok := v_ok and coalesce(public._has_keys(s, array['opened', 'title', 'url']), false);
        exit when not v_ok;
        v_ok := public._short(s, 'title', 200) and public._short(s, 'url', 1000) and s ->> 'url' ~ '^https://[^\s<>"]+$'
          and jsonb_typeof(s -> 'opened') = 'boolean';
        exit when not v_ok;
      end loop;
      exit when not v_ok;
    end loop;
  end if;
  if not v_ok then perform public._fail('invalid_input', '{"field":"points"}'); end if;
end $$;

-- 대표가 부르는 함수 ---------------------------------------------------------

-- 새 출입증을 만들어 한 번만 돌려준다. 옛 출입증은 바로 막힌다.
create function public.issue_reviewer_pass() returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.reviewer_passes (user_id, token_hash) values (v_user, public._token_hash(v_token))
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_seen_at = null;
  return v_token;
end $$;

create function public.revoke_reviewer_pass() returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public._lock_company();
begin
  delete from public.reviewer_passes where user_id = v_user;
end $$;

create function public.reviewer_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := public._user();
  v_pass public.reviewer_passes;
begin
  select * into v_pass from public.reviewer_passes where user_id = v_user;
  return jsonb_build_object('has_pass', v_pass.user_id is not null, 'issued_at', v_pass.created_at, 'last_seen_at', v_pass.last_seen_at,
    'used', 10 - (public._reviewer_quota(v_user, now()) ->> 'month')::integer, 'month_limit', 10);
end $$;

-- 심사역 창구 --------------------------------------------------------------

-- 매수 금액, 순자산, 현금은 내보내지 않는다.
create function public.reviewer_inbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._reviewer();
  v_quota jsonb := public._reviewer_quota(v_user, now());
  v_equity numeric := public._equity(v_user);
  v_list jsonb;
begin
  update public.reviewer_passes set last_seen_at = now() where user_id = v_user;
  select jsonb_agg(to_jsonb(x) order by x.submitted_at, x.id) into v_list from (
    select p.id, p.submitted_at, p.ticker, p.company_name, p.max_price_usd::text as max_price_usd, p.memo,
      case when v_equity > 0 then round((p.amount_usd
        + coalesce((select h.value from public._positions(v_user) h where h.ticker = p.ticker), 0)) * 100 / v_equity, 2)::text end as weight_pct
    from public.proposals p
    where p.user_id = v_user and p.status = 'submitted' and p.side = 'buy'
      and not exists (select 1 from public.ai_reviews r where r.proposal_id = p.id and r.submitted_at = p.submitted_at)
    order by p.submitted_at, p.id
    limit least((v_quota ->> 'month')::integer, (v_quota ->> 'today')::integer)
  ) x;
  return jsonb_build_object('proposals', coalesce(v_list, '[]'), 'remaining_month', v_quota -> 'month', 'remaining_today', v_quota -> 'today');
end $$;

create function public.reviewer_file(p_proposal uuid, p_submitted_at timestamptz, p_points jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._reviewer();
  p public.proposals;
  v_quota jsonb;
  v_id bigint;
begin
  perform 1 from public.companies where user_id = v_user for update;
  p := public._own_proposal(v_user, p_proposal);
  -- 답을 못 받아 다시 보낸 반론
  select id into v_id from public.ai_reviews where proposal_id = p.id and submitted_at = p_submitted_at;
  if found then return v_id; end if;
  if p.status <> 'submitted' or p.side <> 'buy' or p.submitted_at is distinct from p_submitted_at then perform public._fail('wrong_status'); end if;
  v_quota := public._reviewer_quota(v_user, now());
  if least((v_quota ->> 'month')::integer, (v_quota ->> 'today')::integer) < 1 then perform public._fail('review_limit'); end if;
  perform public._check_points(p_points);
  insert into public.ai_reviews (user_id, proposal_id, submitted_at, snapshot, points)
  values (v_user, p.id, p.submitted_at, jsonb_build_object('ticker', p.ticker, 'company_name', p.company_name,
    'max_price_usd', p.max_price_usd::text, 'memo', p.memo), p_points)
  returning id into v_id;
  return v_id;
end $$;

-- 권한 --------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['reviewer_passes', 'ai_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "본인만 읽기" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
grant select on public.ai_reviews to authenticated;
grant select (user_id, created_at, last_seen_at) on public.reviewer_passes to authenticated;

revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on function
  public._token_hash(text), public._reviewer(), public._reviewer_quota(uuid, timestamptz), public._short(jsonb, text, integer),
  public._has_keys(jsonb, text[]), public._check_points(jsonb), public.issue_reviewer_pass(), public.revoke_reviewer_pass(),
  public.reviewer_status(), public.reviewer_inbox(), public.reviewer_file(uuid, timestamptz, jsonb)
from public, anon, authenticated;
grant execute on function public.issue_reviewer_pass(), public.revoke_reviewer_pass(), public.reviewer_status() to authenticated;
-- 로그인 없이 부를 수 있는 함수는 이 둘뿐이다. 둘 다 출입증부터 확인한다.
grant execute on function public.reviewer_inbox(), public.reviewer_file(uuid, timestamptz, jsonb) to anon;
