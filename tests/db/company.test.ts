import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const rules = async (id: string) =>
  (await db.admin.query("select * from rule_sets where user_id = $1 order by version desc", [id])).rows;

test("분기 첫 7일만 사규를 고칠 수 있다 (한국 시각)", async () => {
  for (const [ts, open] of [
    ["2027-01-01T00:00:00+09:00", true],
    ["2027-01-07T23:59:59+09:00", true],
    ["2027-01-08T00:00:00+09:00", false],
    ["2026-12-31T23:59:59+09:00", false],
    ["2027-02-01T12:00:00+09:00", false],
    ["2027-10-03T12:00:00+09:00", true],
  ] as const) {
    const r = await db.admin.query("select public.is_rule_window($1) as ok", [ts]);
    expect([ts, r.rows[0].ok]).toEqual([ts, open]);
  }
});

test("기본 사규로 창업하고 두 번 창업할 수 없다", async () => {
  const me = await db.user();
  await rpc(me.db, "found_company", { p_name: " 나무투자 ", p_rules: {} });
  expect((await db.admin.query("select name from companies where user_id = $1", [me.id])).rows[0].name).toBe("나무투자");
  expect((await rules(me.id))[0]).toMatchObject({
    version: 1, max_position_pct: "10", maturation_hours: 24, drawdown_pct: "15",
    approval_valid_days: 7, price_valid_days: 7,
  });
  await expectCode(rpc(me.db, "found_company", { p_name: "또", p_rules: {} }), "already_founded");
});

test.each([
  [{ maturation_hours: 1 }], [{ maturation_hours: 24.5 }], [{ max_position_pct: 0 }], [{ max_position_pct: 101 }],
  [{ drawdown_pct: "NaN" }], [{ approval_valid_days: 31 }], [{ price_valid_days: -1 }], [{ max_position_pct: null }],
])("허용 범위를 벗어난 사규는 거절한다: %j", async (p_rules) => {
  const me = await db.user();
  await expectCode(rpc(me.db, "found_company", { p_name: "급한투자", p_rules }), "invalid_input");
});

test("이름이 비면 창업할 수 없다", async () => {
  const me = await db.user();
  await expectCode(rpc(me.db, "found_company", { p_name: "  ", p_rules: {} }), "invalid_input");
});

test("로그인하지 않았거나 창업 전이면 거절한다", async () => {
  const me = await db.user();
  await expectCode(rpc(me.db, "amend_rules", { p_rules: {} }), "no_company");
  const nobody = await db.as("");
  await expectCode(rpc(nobody, "found_company", { p_name: "x", p_rules: {} }), "not_signed_in");
});

test("개정 기간에만 새 판이 생기고 이전 판은 남는다", async () => {
  const me = await db.user();
  await rpc(me.db, "found_company", { p_name: "나무투자", p_rules: { max_position_pct: 8 } });
  // 달력 대신 개정 기간 여부를 고정한다. 이 데이터베이스는 이 파일만 쓴다.
  const force = (open: boolean) => db.admin.query(
    `create or replace function public.is_rule_window(ts timestamptz) returns boolean
     language sql immutable set search_path = '' as 'select ${open}'`);
  await force(false);
  await expectCode(rpc(me.db, "amend_rules", { p_rules: { drawdown_pct: 12 } }), "rules_window_closed");
  await force(true);
  expect(await rpc(me.db, "amend_rules", { p_rules: { drawdown_pct: 12 } })).toBe(2);
  const all = await rules(me.id);
  expect(all.map((r) => [r.version, r.max_position_pct, r.drawdown_pct])).toEqual([[2, "8", "12"], [1, "8", "15"]]);
});
