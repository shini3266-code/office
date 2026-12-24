import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { approve, buyDraft, company, status, submit, trade } from "./helpers";

let db: Db;
let me: User;
let other: User;
let proposalId: string;
let tables: string[];
let functions: { sig: string; name: string }[];

beforeAll(async () => {
  db = await startDb();
  me = await company(db, "10000");
  other = await company(db, "10000");
  proposalId = await submit(me, buyDraft());
  await trade(me, { accident_note: "x" });
  tables = (await db.admin.query("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename);
  functions = (await db.admin.query(
    `select p.oid::regprocedure::text as sig, p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'`)).rows;
});
afterAll(() => db?.stop());

test("표마다 본인 행만 보이고 직접 쓸 수 없다", async () => {
  expect(tables.length).toBeGreaterThan(9);
  for (const t of tables) {
    const { rows } = await other.db.query(`select user_id from public.${t}`);
    expect([t, rows.filter((r) => r.user_id !== other.id)]).toEqual([t, []]);
    for (const sql of [`insert into public.${t} default values`, `update public.${t} set user_id = user_id`,
      `delete from public.${t}`, `truncate public.${t}`]) {
      await expect(me.db.query(sql), sql).rejects.toThrow(/permission denied/);
    }
  }
  expect((await me.db.query("select id from public.proposals")).rows).toEqual([{ id: proposalId }]);
  expect((await me.db.query("select ticker from public.trades")).rows).toEqual([{ ticker: "AAA" }]);
});

/** 로그인 없이 부를 수 있는 함수는 이 넷뿐이다. 모두 출입증부터 확인한다. */
const DESKS = ["analyst_file", "analyst_inbox", "reviewer_file", "reviewer_inbox"];

test("로그인하지 않으면 AI 직원 창구 네 개 말고는 읽기와 실행이 모두 막힌다", async () => {
  for (const t of tables) {
    const { rows } = await db.admin.query("select has_table_privilege('anon', $1, 'select') as ok", [`public.${t}`]);
    expect([t, rows[0].ok]).toEqual([t, false]);
  }
  const open: string[] = [];
  for (const f of functions) {
    const { rows } = await db.admin.query("select has_function_privilege('anon', $1, 'execute') as ok", [f.sig]);
    if (rows[0].ok) open.push(f.name);
  }
  expect(open.sort()).toEqual(DESKS);
});

test("맞는 출입증이 있어도 창구 네 개 말고는 아무것도 못 한다", async () => {
  const guest = await db.guest({ "x-reviewer-token": await rpc(me.db, "issue_reviewer_pass") });
  expect((await rpc(guest, "reviewer_inbox")).proposals).toHaveLength(1);
  expect((await rpc(guest, "analyst_inbox")).requests).toEqual([]);
  for (const t of tables) await expect(guest.query(`select * from public.${t}`), t).rejects.toThrow(/permission denied/);
  for (const sql of [`select public.approve_proposal('${proposalId}', '네')`, "select public.record_trade('{}', gen_random_uuid())",
    "select public.issue_reviewer_pass()", "select public.analyst_status()", "select public.cancel_research(gen_random_uuid())", "select public.company_status()"])
    await expect(guest.query(sql), sql).rejects.toThrow(/permission denied/);
});

test("밑줄로 시작하는 내부 함수와 남의 사규를 읽는 함수는 직접 부를 수 없다", async () => {
  for (const f of functions) {
    const { rows } = await db.admin.query("select has_function_privilege('authenticated', $1, 'execute') as ok", [f.sig]);
    expect([f.sig, rows[0].ok]).toEqual([f.sig, !f.name.startsWith("_") && f.name !== "current_rules" && !DESKS.includes(f.name)]);
  }
});

test("앞으로 만드는 표와 함수도 기본으로 막혀 있다", async () => {
  await db.admin.query("create table public.later (user_id uuid); create function public.later_fn() returns int language sql as 'select 1'");
  const { rows } = await db.admin.query(
    `select has_table_privilege('authenticated', 'public.later', 'insert') as t,
            has_function_privilege('anon', 'public.later_fn()', 'execute') as f`);
  expect(rows[0]).toEqual({ t: false, f: false });
});

test("다른 사람의 결재서는 승인할 수 없고, 현황은 자기 것만 나온다", async () => {
  await expectCode(approve(other, proposalId), "invalid_input");
  expect((await status(other)).positions).toEqual([]);
});
