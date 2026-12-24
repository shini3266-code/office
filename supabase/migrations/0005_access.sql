-- 본인 행만 읽고, 쓰기는 공개 함수로만 한다. 로그인하지 않으면 아무것도 못 한다.

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('create policy "본인만 읽기" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant select on all tables in schema public to authenticated;

grant execute on function
  public.found_company(text, jsonb),
  public.amend_rules(jsonb),
  public.is_rule_window(timestamptz),
  public.company_status(),
  public.record_cash_flow(jsonb, uuid),
  public.cancel_cash_flow(bigint, text),
  public.record_prices(jsonb, date, uuid),
  public.correct_cash_flow(bigint, numeric, text),
  public.void_prices(uuid, text),
  public.record_fx_rate(numeric, date),
  public.file_drawdown_review(text),
  public.save_draft(uuid, jsonb),
  public.submit_proposal(uuid),
  public.revise_proposal(uuid),
  public.approve_proposal(uuid, text),
  public.close_proposal(uuid, text, text),
  public.save_holding_memo(text, jsonb),
  public.record_trade(jsonb, uuid),
  public.record_inherited(jsonb, uuid),
  public.record_split(text, integer, integer, numeric, date, uuid),
  public.cancel_trade(bigint, text)
to authenticated;

-- 앞으로 만드는 표와 함수도 명시적으로 열기 전에는 막아 둔다.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
