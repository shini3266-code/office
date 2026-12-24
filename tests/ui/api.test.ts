import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createSupabaseApi, TABLES } from "../../src/data/api";
import { ERROR_CODES, errorMessage } from "../../src/data/errors";
import { emptyDraft, missingFields } from "../../src/pages/approvals/state";
import { startDb, type Db } from "../db/harness";
import { proposal } from "./setup";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const flow = { kind: "deposit", usd_amount: "1", occurred_on: "2026-12-24" } as const;
const tradeInput = { kind: "buy", ticker: "A", trade_date: "2026-12-24", quantity: "1", price: "1", fee: "0", tax: "0", fx_rate: "1" } as const;

test("API가 부르는 이름과 인자가 DB 함수와 일치하고, 열린 함수를 모두 쓴다", async () => {
  const calls: [string, string[]][] = [];
  const client = { rpc: vi.fn(async (name: string, args: object = {}) => { calls.push([name, Object.keys(args).sort()]); return { data: null, error: null }; }) };
  const api = createSupabaseApi(client as never);
  await api.foundCompany("x", {});
  await api.amendRules({});
  await api.companyStatus();
  await api.recordCashFlow(flow, "r");
  await api.cancelCashFlow(1, "x");
  await api.recordPrices([{ ticker: "A", price: "1" }], "2026-12-24", "r");
  await api.voidPrices("b", "x");
  await api.correctCashFlow(1, "5", "x");
  await api.recordFxRate("1400", "2026-12-24");
  await api.fileDrawdownReview("x");
  await api.saveDraft("id", { side: "buy", ticker: "", company_name: "", memo: {} });
  await api.submitProposal("id");
  await api.reviseProposal("id");
  await api.approveProposal("id", "x");
  await api.closeProposal("id", "withdraw", "");
  await api.saveHoldingMemo("A", { reasons: [], exit_conditions: [] });
  await api.recordTrade(tradeInput, "r");
  await api.recordInherited([], "r");
  await api.recordSplit({ ticker: "A", newShares: 2, oldShares: 1, price: "1", date: "2026-12-24" }, "r");
  await api.cancelTrade(1, "x");

  const { rows } = await db.admin.query(
    `select p.proname as name, coalesce(p.proargnames, '{}') as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute') and p.proname <> 'is_rule_window'`);
  const byName = (a: [string, string[]], b: [string, string[]]) => a[0].localeCompare(b[0]);
  expect(calls.sort(byName)).toEqual(rows.map((r): [string, string[]] => [r.name, [...r.args].sort()]).sort(byName));
});

test("읽는 표와 칸이 모두 실제로 있고, 숫자는 문자열로 읽으며, 백업에서 빠진 칸이 없다", async () => {
  const { rows } = await db.admin.query(
    "select table_name as t, column_name as c, data_type as d from information_schema.columns where table_schema = 'public'");
  const actual: Record<string, string[]> = {};
  for (const r of rows) (actual[r.t] ??= []).push(r.d === "numeric" ? `${r.c}::text` : r.c);
  const mine = Object.fromEntries(Object.entries(TABLES).map(([t, d]) => [t, d.columns.split(",").sort()]));
  for (const cols of Object.values(actual)) cols.sort();
  expect(mine).toEqual(actual);
});

test("모든 오류 코드에 한국어 문구가 있고, SQL이 내는 코드를 빠짐없이 다룬다", async () => {
  const { rows } = await db.admin.query(
    `select distinct m[1] as code from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
     regexp_matches(p.prosrc, '_fail\\(''([a-z_]+)''', 'g') m where n.nspname = 'public'`);
  expect(rows.map((r) => r.code).filter((c) => !ERROR_CODES.includes(c))).toEqual([]);
  for (const c of ERROR_CODES) expect([c, errorMessage({ message: c })]).toEqual([c, expect.stringMatching(/[가-힣]/)]);
});

test("숫자가 있는 오류는 숫자를 함께 보여준다", () => {
  const text = errorMessage({ message: "over_position_limit", details: '{"weight_pct":"12.00","limit_pct":"10","max_amount":"800.00"}' });
  expect(text).toBe("승인하면 비중이 12.00%입니다. 사규 한도는 10%이고, 지금 신청할 수 있는 금액은 $800.00까지입니다.");
});

test("연결이 안 되면 프로젝트가 멈췄을 가능성을 안내한다", () => {
  expect(errorMessage(new TypeError("Failed to fetch"))).toContain("Supabase 프로젝트가 일시 중지");
  expect(errorMessage({ message: "TypeError: Load failed" })).toContain("Supabase 프로젝트가 일시 중지");
});

test("권한 오류와 만료된 로그인은 다시 로그인하라고 안내한다", () => {
  for (const e of [{ code: "42501", message: "permission denied for table trades" }, { code: "PGRST301", message: "JWT expired" }])
    expect(errorMessage(e)).toContain("다시 로그인");
});

test("1000행이 넘는 표도 끝까지 읽는다", async () => {
  const total = 2001;
  const query = (table: string) => {
    let from = 0, to = 0;
    const q: any = {
      select: () => q, order: () => q,
      range: (a: number, b: number) => { from = a; to = b; return q; },
      then: (ok: (v: unknown) => unknown) => ok({
        data: table === "trades" ? Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => ({ id: from + i })) : [], error: null }),
    };
    return q;
  };
  const backup = await createSupabaseApi({ from: query } as never).exportAll();
  expect(backup.format).toBe(1);
  expect(Object.keys(backup.tables).sort()).toEqual(Object.keys(TABLES).sort());
  expect(backup.tables.trades.map((r: any) => r.id)).toEqual(Array.from({ length: total }, (_, i) => i));
});

test("화면의 빈칸 판정이 서버와 같다", async () => {
  const full = proposal().draft;
  const cases = [emptyDraft("buy"), emptyDraft("sell"), full,
    ...Object.keys(full.memo).map((k) => ({ ...full, memo: { ...full.memo, [k]: undefined } })),
    { ...full, memo: { ...full.memo, reasons: ["하나", "둘", " "] } }, { ...full, amount_usd: " " }];
  for (const d of cases) {
    const { rows } = await db.admin.query("select _missing($1) as m", [JSON.stringify(d)]);
    expect(missingFields(d)).toEqual(rows[0].m);
  }
});
