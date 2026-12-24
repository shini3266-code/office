-- 회사와 사규. 모든 쓰기는 함수로만 한다. (권한은 0005에서 정리)

create table public.companies (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  founded_at timestamptz not null default now(),
  -- 최고점 판정을 다시 시작한 기준가 기록 번호. 원인 점검서를 내면 바뀐다.
  peak_from_id bigint not null default 0
);

create table public.rule_sets (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  version integer not null,
  max_position_pct numeric not null,
  maturation_hours integer not null,
  drawdown_pct numeric not null,
  approval_valid_days integer not null,
  price_valid_days integer not null,
  effective_at timestamptz not null default now(),
  unique (user_id, version)
);

-- 화면이 한국어 문구로 바꿔 보여줄 오류. message는 코드, detail은 JSON 값이다.
create function public._fail(p_code text, p_detail jsonb default '{}') returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using detail = p_detail::text;
end $$;

-- 0 이상의 평범한 십진수만 받는다. NaN, Infinity, 음수, 지수 표기는 거절한다.
create function public._num(p_from jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare v text := p_from ->> p_key;
begin
  if v is null or v !~ '^[0-9]{1,15}(\.[0-9]{1,10})?$' then
    perform public._fail('invalid_input', jsonb_build_object('field', p_key));
  end if;
  return v::numeric;
end $$;

create function public._int(p_from jsonb, p_key text) returns integer
language plpgsql immutable set search_path = '' as $$
declare v numeric := public._num(p_from, p_key);
begin
  if v <> trunc(v) or v > 1000000 then
    perform public._fail('invalid_input', jsonb_build_object('field', p_key));
  end if;
  return v::integer;
end $$;

create function public._user() returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then perform public._fail('not_signed_in'); end if;
  return v;
end $$;

-- 한 회사의 쓰기는 차례대로 처리한다.
create function public._lock_company() returns uuid
language plpgsql set search_path = '' as $$
declare v uuid := public._user();
begin
  perform 1 from public.companies where user_id = v for update;
  if not found then perform public._fail('no_company'); end if;
  return v;
end $$;

create function public.is_rule_window(ts timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select extract(month from ts at time zone 'Asia/Seoul') in (1, 4, 7, 10)
     and extract(day from ts at time zone 'Asia/Seoul') <= 7
$$;

create function public.current_rules(p_user uuid) returns public.rule_sets
language sql stable set search_path = '' as $$
  select * from public.rule_sets where user_id = p_user order by version desc limit 1
$$;

create function public._add_rules(p_user uuid, p_base jsonb, p_rules jsonb) returns integer
language plpgsql set search_path = '' as $$
declare
  r jsonb := p_base || coalesce(p_rules, '{}');
  v_position numeric := public._num(r, 'max_position_pct');
  v_hours integer := public._int(r, 'maturation_hours');
  v_drawdown numeric := public._num(r, 'drawdown_pct');
  v_approval integer := public._int(r, 'approval_valid_days');
  v_price integer := public._int(r, 'price_valid_days');
  v_version integer;
begin
  if v_position <= 0 or v_position > 100 then perform public._fail('invalid_input', '{"field":"max_position_pct"}'); end if;
  if v_hours not between 24 and 168 then perform public._fail('invalid_input', '{"field":"maturation_hours"}'); end if;
  if v_drawdown <= 0 or v_drawdown > 100 then perform public._fail('invalid_input', '{"field":"drawdown_pct"}'); end if;
  if v_approval not between 1 and 30 then perform public._fail('invalid_input', '{"field":"approval_valid_days"}'); end if;
  if v_price not between 1 and 30 then perform public._fail('invalid_input', '{"field":"price_valid_days"}'); end if;

  select coalesce(max(version), 0) + 1 into v_version from public.rule_sets where user_id = p_user;
  insert into public.rule_sets
    (user_id, version, max_position_pct, maturation_hours, drawdown_pct, approval_valid_days, price_valid_days)
  values (p_user, v_version, v_position, v_hours, v_drawdown, v_approval, v_price);
  return v_version;
end $$;

create function public.found_company(p_name text, p_rules jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._user();
  v_name text := btrim(coalesce(p_name, ''));
begin
  if length(v_name) not between 1 and 40 then perform public._fail('invalid_input', '{"field":"name"}'); end if;
  insert into public.companies (user_id, name) values (v_user, v_name) on conflict do nothing;
  if not found then perform public._fail('already_founded'); end if;
  perform public._add_rules(v_user,
    '{"max_position_pct":10,"maturation_hours":24,"drawdown_pct":15,"approval_valid_days":7,"price_valid_days":7}',
    p_rules);
  return v_user;
end $$;

create function public.amend_rules(p_rules jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := public._lock_company();
begin
  if not public.is_rule_window(now()) then perform public._fail('rules_window_closed'); end if;
  return public._add_rules(v_user, to_jsonb(public.current_rules(v_user)), p_rules);
end $$;
