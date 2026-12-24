-- 결재서. 제출과 승인은 같은 검사(_check_proposal)를 거친다.

create table public.proposals (
  id uuid primary key,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  side text not null check (side in ('buy', 'sell')),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'filled', 'rejected', 'withdrawn')),
  -- 화면에 입력한 그대로. 아래 칸들은 제출할 때 채운다.
  draft jsonb not null,
  ticker text,
  company_name text,
  amount_usd numeric,
  max_price_usd numeric,
  quantity numeric,
  memo jsonb,
  exit_condition_id text,
  rule_version integer,
  submitted_at timestamptz,
  ready_at timestamptz,
  approved_at timestamptz,
  expires_at timestamptz,
  approval_answer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index proposals_user on public.proposals (user_id, status);
alter table public.trades add constraint trades_proposal_fk foreign key (proposal_id) references public.proposals (id);
create index trades_proposal on public.trades (proposal_id);

create table public.proposal_events (
  id bigint generated always as identity primary key,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  user_id uuid not null references public.companies (user_id) on delete cascade,
  kind text not null,
  note text,
  created_at timestamptz not null default now()
);
create index proposal_events_proposal on public.proposal_events (proposal_id);
create index proposal_events_user on public.proposal_events (user_id);

create table public.holding_memos (
  user_id uuid not null references public.companies (user_id) on delete cascade,
  ticker text not null,
  memo jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, ticker)
);

-- 빈칸 검사 ---------------------------------------------------------------

create function public._blank(p_from jsonb, p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(btrim(p_from ->> p_key, E' \t\r\n'), '') = ''
$$;

create function public._array(p_from jsonb, p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_from -> p_key) = 'array' then p_from -> p_key else '[]' end
$$;

create function public._reasons_ok(p_memo jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select count(*) filter (where btrim(v, E' \t\r\n') <> '') = 3 and count(*) = 3
  from jsonb_array_elements_text(public._array(p_memo, 'reasons')) v
$$;

create function public._exits_ok(p_memo jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select count(*) > 0 and count(distinct v ->> 'id') = count(*)
     and bool_and(not public._blank(v, 'id') and not public._blank(v, 'text'))
  from jsonb_array_elements(public._array(p_memo, 'exit_conditions')) v
$$;

create function public._bears_ok(p_memo jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select count(*) = 3 and bool_and(not public._blank(v, 'risk') and not public._blank(v, 'answer'))
  from jsonb_array_elements(public._array(p_memo, 'bear_cases')) v
$$;

create function public._missing(p_draft jsonb) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  m jsonb := coalesce(p_draft -> 'memo', '{}');
  r text[] := '{}';
  k text;
begin
  foreach k in array array['ticker', 'company_name'] loop
    if public._blank(p_draft, k) then r := r || k; end if;
  end loop;
  if p_draft ->> 'side' = 'sell' then
    if public._blank(p_draft, 'quantity') then r := r || 'quantity'::text; end if;
    if public._blank(m, 'reason') then r := r || 'reason'::text; end if;
    return r;
  end if;
  foreach k in array array['amount_usd', 'max_price_usd'] loop
    if public._blank(p_draft, k) then r := r || k; end if;
  end loop;
  if not public._reasons_ok(m) then r := r || 'reasons'::text; end if;
  foreach k in array array['why_now', 'why_price', 'why_size'] loop
    if public._blank(m, k) then r := r || k; end if;
  end loop;
  if not public._bears_ok(m) then r := r || 'bear_cases'::text; end if;
  if not public._exits_ok(m) then r := r || 'exit_conditions'::text; end if;
  foreach k in array array['worst_loss_usd', 'worst_impact'] loop
    if public._blank(m, k) then r := r || k; end if;
  end loop;
  foreach k in array array['no_debt', 'understand'] loop
    if m -> k is distinct from 'true'::jsonb then r := r || k; end if;
  end loop;
  return r;
end $$;

-- 계산 --------------------------------------------------------------------

-- 승인됐지만 아직 체결하지 않은 몫. 만료된 승인은 세지 않는다.
create function public._open_approvals(p_user uuid)
returns table (id uuid, side text, ticker text, amount numeric, quantity numeric)
language sql stable set search_path = '' as $$
  select p.id, p.side, p.ticker,
    greatest(p.amount_usd - coalesce(sum(round(t.quantity * t.price, 2)), 0), 0),
    greatest(p.quantity - coalesce(sum(t.quantity), 0), 0)
  from public.proposals p
  left join public.trades t on t.proposal_id = p.id and t.canceled_at is null
  where p.user_id = p_user and p.status = 'approved' and p.expires_at > now()
  group by p.id
$$;

-- 보유 종목마다 미리 정해 둔 매도 조건
create function public._exit_conditions(p_user uuid, p_ticker text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.src || ':' || (c ->> 'id'), 'text', c ->> 'text') order by s.src), '[]')
  from (
    select 'holding' as src, memo from public.holding_memos where user_id = p_user and ticker = p_ticker
    union all
    select p.id::text, p.memo from public.proposals p
    where p.user_id = p_user and p.ticker = p_ticker and p.side = 'buy'
      and exists (select 1 from public.trades t where t.proposal_id = p.id and t.kind = 'buy' and t.canceled_at is null)
  ) s, jsonb_array_elements(s.memo -> 'exit_conditions') c
$$;

create function public._check_proposal(p public.proposals) returns void
language plpgsql stable set search_path = '' as $$
declare
  v_rules public.rule_sets := public.current_rules(p.user_id);
  v_equity numeric; v_used numeric; v_free numeric; v_stale jsonb;
begin
  if p.side = 'sell' then
    v_free := public._held(p.user_id, p.ticker) - coalesce((select sum(o.quantity) from public._open_approvals(p.user_id) o
      where o.side = 'sell' and o.ticker = p.ticker and o.id <> p.id), 0);
    if p.quantity > v_free then
      perform public._fail('insufficient_shares', jsonb_build_object('available', trim_scale(greatest(v_free, 0))::text));
    end if;
    if p.exit_condition_id is not null and not exists (
      select 1 from jsonb_array_elements(public._exit_conditions(p.user_id, p.ticker)) c where c ->> 'id' = p.exit_condition_id
    ) then perform public._fail('invalid_input', '{"field":"exit_condition_id"}'); end if;
    return;
  end if;

  if (public._status(p.user_id) ->> 'buy_blocked')::boolean then perform public._fail('buying_blocked'); end if;

  select jsonb_agg(x.ticker) into v_stale from public._positions(p.user_id) x
  where x.price_date is null or (now() at time zone 'America/New_York')::date - x.price_date > v_rules.price_valid_days;
  if v_stale is not null then perform public._fail('stale_price', jsonb_build_object('tickers', v_stale)); end if;

  if public._held(p.user_id, p.ticker) > 0 and public._exit_conditions(p.user_id, p.ticker) = '[]' then
    perform public._fail('holding_memo_required', jsonb_build_object('ticker', p.ticker));
  end if;

  v_free := public._cash(p.user_id) - coalesce((select sum(o.amount) from public._open_approvals(p.user_id) o
    where o.side = 'buy' and o.id <> p.id), 0);
  if p.amount_usd > v_free then
    perform public._fail('insufficient_cash', jsonb_build_object('available', greatest(v_free, 0)::text));
  end if;

  v_equity := public._equity(p.user_id);
  v_used := coalesce((select x.value from public._positions(p.user_id) x where x.ticker = p.ticker), 0)
    + coalesce((select sum(o.amount) from public._open_approvals(p.user_id) o
        where o.side = 'buy' and o.ticker = p.ticker and o.id <> p.id), 0);
  if (v_used + p.amount_usd) * 100 > v_equity * v_rules.max_position_pct then
    perform public._fail('over_position_limit', jsonb_build_object(
      'weight_pct', round((v_used + p.amount_usd) * 100 / v_equity, 2)::text,
      'limit_pct', trim_scale(v_rules.max_position_pct)::text,
      'max_amount', greatest(trunc(v_equity * v_rules.max_position_pct / 100 - v_used, 2), 0)::text));
  end if;
end $$;

create function public._log_proposal(p public.proposals, p_kind text, p_note text default null) returns void
language sql set search_path = '' as $$
  insert into public.proposal_events (proposal_id, user_id, kind, note) values (p.id, p.user_id, p_kind, p_note)
$$;

create function public._own_proposal(p_user uuid, p_id uuid) returns public.proposals
language plpgsql stable set search_path = '' as $$
declare p public.proposals;
begin
  select * into p from public.proposals where id = p_id and user_id = p_user;
  if not found then perform public._fail('invalid_input', '{"field":"id"}'); end if;
  return p;
end $$;

-- 공개 함수 ---------------------------------------------------------------

-- 저장한 시각을 돌려준다. 다른 기기에서 고친 글을 알아챌 때 쓴다.
create function public.save_draft(p_id uuid, p_draft jsonb) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.proposals;
begin
  if p_id is null or jsonb_typeof(p_draft) is distinct from 'object' or length(p_draft::text) > 60000
     or coalesce(p_draft ->> 'side', '') not in ('buy', 'sell') then
    perform public._fail('invalid_input', '{"field":"draft"}');
  end if;
  select * into p from public.proposals where id = p_id;
  if not found then
    insert into public.proposals (id, user_id, side, draft) values (p_id, v_user, p_draft ->> 'side', p_draft) returning * into p;
    return p.updated_at;
  end if;
  if p.user_id <> v_user then perform public._fail('invalid_input', '{"field":"id"}'); end if;
  if p.status <> 'draft' then perform public._fail('wrong_status'); end if;
  update public.proposals set draft = p_draft, side = p_draft ->> 'side', updated_at = now() where id = p_id returning * into p;
  return p.updated_at;
end $$;

create function public.submit_proposal(p_id uuid) returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.proposals := public._own_proposal(v_user, p_id);
  v_rules public.rule_sets := public.current_rules(v_user);
  v_missing text[];
begin
  if p.status <> 'draft' then perform public._fail('wrong_status'); end if;
  v_missing := public._missing(p.draft);
  if cardinality(v_missing) > 0 then
    perform public._fail('incomplete', jsonb_build_object('fields', to_jsonb(v_missing)));
  end if;

  p.ticker := public._ticker(p.draft ->> 'ticker');
  p.company_name := public._text(p.draft ->> 'company_name', 'company_name');
  p.memo := p.draft -> 'memo';
  p.exit_condition_id := null;
  p.amount_usd := null; p.max_price_usd := null; p.quantity := null;
  if p.side = 'buy' then
    p.amount_usd := public._cents(p.draft, 'amount_usd');
    p.max_price_usd := public._pos(p.draft, 'max_price_usd');
    perform public._num(p.memo, 'worst_loss_usd');
  else
    p.quantity := public._pos(p.draft, 'quantity');
    p.exit_condition_id := nullif(p.draft ->> 'exit_condition_id', '');
  end if;
  perform public._check_proposal(p);

  update public.proposals set
    status = 'submitted', ticker = p.ticker, company_name = p.company_name, amount_usd = p.amount_usd,
    max_price_usd = p.max_price_usd, quantity = p.quantity, memo = p.memo, exit_condition_id = p.exit_condition_id,
    rule_version = v_rules.version, submitted_at = now(),
    ready_at = now() + case when p.exit_condition_id is null then make_interval(hours => v_rules.maturation_hours) else interval '0' end,
    updated_at = now()
  where id = p_id returning * into p;
  perform public._log_proposal(p, 'submit');
  return p;
end $$;

create function public.revise_proposal(p_id uuid) returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.proposals := public._own_proposal(v_user, p_id);
begin
  if p.status <> 'submitted' then perform public._fail('wrong_status'); end if;
  update public.proposals set status = 'draft', submitted_at = null, ready_at = null, updated_at = now()
  where id = p_id returning * into p;
  perform public._log_proposal(p, 'revise');
  return p;
end $$;

create function public.approve_proposal(p_id uuid, p_answer text) returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.proposals := public._own_proposal(v_user, p_id);
begin
  if p.status <> 'submitted' then perform public._fail('wrong_status'); end if;
  if now() < p.ready_at then perform public._fail('not_matured', jsonb_build_object('ready_at', p.ready_at)); end if;
  if coalesce(btrim(p_answer, E' \t\r\n'), '') = '' then perform public._fail('incomplete', '{"fields":["answer"]}'); end if;
  perform public._check_proposal(p);
  update public.proposals set
    status = 'approved', approved_at = now(), approval_answer = public._text(p_answer, 'answer'),
    expires_at = now() + make_interval(days => (public.current_rules(v_user)).approval_valid_days), updated_at = now()
  where id = p_id returning * into p;
  perform public._log_proposal(p, 'approve', p.approval_answer);
  return p;
end $$;

create function public.close_proposal(p_id uuid, p_action text, p_note text) returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  p public.proposals := public._own_proposal(v_user, p_id);
  v_traded boolean := exists (select 1 from public.trades where proposal_id = p_id and canceled_at is null);
  v_next text;
begin
  v_next := case
    when p_action = 'reject' and p.status = 'submitted' then 'rejected'
    when p_action = 'withdraw' and p.status in ('draft', 'submitted', 'approved') and not v_traded then 'withdrawn'
    when p_action = 'filled' and p.status = 'approved' and v_traded then 'filled'
  end;
  if v_next is null then perform public._fail('wrong_status'); end if;
  update public.proposals set status = v_next, updated_at = now() where id = p_id returning * into p;
  perform public._log_proposal(p, v_next, nullif(btrim(p_note), ''));
  return p;
end $$;

create function public.save_holding_memo(p_ticker text, p_memo jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._lock_company();
  v_ticker text := public._ticker(p_ticker);
begin
  if public._held(v_user, v_ticker) <= 0 then perform public._fail('invalid_input', '{"field":"ticker"}'); end if;
  if length(p_memo::text) > 60000 then perform public._fail('invalid_input', '{"field":"memo"}'); end if;
  if not public._reasons_ok(p_memo) or not public._exits_ok(p_memo) then perform public._fail('incomplete'); end if;
  insert into public.holding_memos (user_id, ticker, memo) values (v_user, v_ticker, p_memo)
  on conflict (user_id, ticker) do update set memo = excluded.memo, updated_at = now();
end $$;

create or replace function public.company_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := public._user();
begin
  if not exists (select 1 from public.companies where user_id = v_user) then perform public._fail('no_company'); end if;
  return public._status(v_user) || jsonb_build_object(
    'available_cash', round(public._cash(v_user)
      - coalesce((select sum(amount) from public._open_approvals(v_user) where side = 'buy'), 0), 2)::text,
    'exit_conditions', coalesce((select jsonb_object_agg(ticker, public._exit_conditions(v_user, ticker))
      from public._positions(v_user)), '{}'),
    -- 최근에 직접 입력한 현재가. 오타를 골라 취소할 때 쓴다.
    'price_entries', coalesce((select jsonb_agg(jsonb_build_object('batch_id', n.batch_id, 'price_date', l.price_date, 'prices', l.prices) order by n.id desc)
      from (select id, batch_id from public.nav_points where user_id = v_user and cause = 'prices' and voided_at is null order by id desc limit 10) n
      cross join lateral (select min(price_date) as price_date,
          jsonb_agg(jsonb_build_object('ticker', ticker, 'price', trim_scale(price)::text) order by ticker) as prices
        from public.prices where user_id = v_user and batch_id = n.batch_id) l), '[]'));
end $$;
