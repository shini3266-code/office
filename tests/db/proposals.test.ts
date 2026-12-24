import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { ago, approve, approved, buyDraft, company, fullMemo, nyDate, prices, sellDraft, status, submit } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

/** 현금으로 산 것처럼 관리자 연결로 보유 종목을 만든다. */
async function hold(u: User, ticker: string, quantity: string, price: string, proposalId: string | null = null) {
  await db.admin.query(
    `insert into trades (user_id, kind, ticker, trade_date, quantity, price, request_id, proposal_id)
     values ($1, 'buy', $2, $3, $4, $5, gen_random_uuid(), $6)`, [u.id, ticker, nyDate(), quantity, price, proposalId]);
  await prices(u, { [ticker]: price });
}
const holdingMemo = { reasons: ["하나", "둘", "셋"], exit_conditions: [{ id: "c1", text: "배당 중단" }] };

describe("매수 결재", () => {
  test("23시간 59분에는 안 되고 24시간에는 승인된다", async () => {
    const me = await company(db, "10000");
    const id = await submit(me, buyDraft());
    await ago(db, id, "23 hours 59 minutes");
    await expectCode(approve(me, id), "not_matured");
    await ago(db, id, "24 hours");
    const p = await approve(me, id);
    expect(p.status).toBe("approved");
    expect(Date.parse(p.expires_at) - Date.parse(p.approved_at)).toBe(7 * 86400_000);
  });

  test("정확히 10%는 통과하고 1센트만 넘어도 반려된다", async () => {
    const me = await company(db, "10000");
    await submit(me, buyDraft({ amount_usd: "1000.00" }));
    await expectCode(submit(me, buyDraft({ amount_usd: "1000.01" })), "over_position_limit");
  });

  test("이미 보유한 금액을 비중에 더한다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "6", "100");
    await rpc(me.db, "save_holding_memo", { p_ticker: "AAA", p_memo: holdingMemo });
    await submit(me, buyDraft({ amount_usd: "400" }));
    await expectCode(submit(me, buyDraft({ amount_usd: "400.01" })), "over_position_limit");
  });

  test("미체결 승인을 합쳐 비중을 검사하고, 승인할 때도 다시 검사한다", async () => {
    const me = await company(db, "10000");
    const late = await submit(me, buyDraft({ amount_usd: "401" }));
    await approved(db, me, buyDraft({ amount_usd: "600" }));
    await expectCode(submit(me, buyDraft({ amount_usd: "401" })), "over_position_limit");
    await ago(db, late, "24 hours");
    await expectCode(approve(me, late), "over_position_limit");
  });

  test("미체결 승인을 합쳐 현금을 검사하고, 만료된 승인은 빼 준다", async () => {
    const me = await company(db, "1000", { max_position_pct: 100 });
    const first = await approved(db, me, buyDraft({ amount_usd: "700" }));
    expect((await status(me)).available_cash).toBe("300.00");
    await expectCode(submit(me, buyDraft({ ticker: "BBB", amount_usd: "300.01" })), "insufficient_cash");
    await db.admin.query("update proposals set expires_at = now() - interval '1 second' where id = $1", [first]);
    expect((await status(me)).available_cash).toBe("1000.00");
    await submit(me, buyDraft({ ticker: "BBB", amount_usd: "300.01" }));
  });

  test.each(Object.keys(fullMemo))("%s 칸이 비면 반려된다", async (key) => {
    const me = await company(db, "10000");
    const memo: Record<string, unknown> = { ...fullMemo };
    delete memo[key];
    await expectCode(submit(me, buyDraft({ memo })), "incomplete");
  });

  test.each([
    ["이유 2개", { reasons: ["하나", "둘", "  "] }],
    ["망할 이유 2개", { bear_cases: fullMemo.bear_cases.slice(0, 2) }],
    ["답변 없음", { bear_cases: [...fullMemo.bear_cases.slice(0, 2), { risk: "규제", answer: "" }] }],
    ["조건이 공백", { exit_conditions: [{ id: "c1", text: " " }] }],
    ["조건이 배열이 아님", { exit_conditions: "없음" }],
    ["빚 확인 안 함", { no_debt: false }],
  ])("%s이면 반려된다", async (_name, over) => {
    const me = await company(db, "10000");
    await expectCode(submit(me, buyDraft({ memo: { ...fullMemo, ...over } })), "incomplete");
  });

  test("빈칸 이름을 모두 알려준다", async () => {
    const me = await company(db, "10000");
    const error = await submit(me, buyDraft({ max_price_usd: "", memo: { ...fullMemo, why_now: "" } })).catch((e) => e);
    expect(JSON.parse(error.detail).fields).toEqual(["max_price_usd", "why_now"]);
  });

  test("제출한 결재서를 고치면 24시간을 다시 센다", async () => {
    const me = await company(db, "10000");
    const id = await submit(me, buyDraft());
    await ago(db, id, "25 hours");
    await expectCode(rpc(me.db, "save_draft", { p_id: id, p_draft: buyDraft() }), "wrong_status");
    await rpc(me.db, "revise_proposal", { p_id: id });
    await submit(me, buyDraft({ amount_usd: "900" }), id);
    await expectCode(approve(me, id), "not_matured");
  });

  test("마지막 질문에 답하지 않으면 승인되지 않는다", async () => {
    const me = await company(db, "10000");
    const id = await submit(me, buyDraft());
    await ago(db, id, "24 hours");
    await expectCode(approve(me, id, "  "), "incomplete");
  });

  test("현재가가 8일 지났으면 먼저 갱신해야 한다", async () => {
    const me = await company(db, "10000");
    await hold(me, "BBB", "1", "100");
    await db.admin.query("update prices set price_date = $2 where user_id = $1", [me.id, nyDate(8)]);
    await expectCode(submit(me, buyDraft()), "stale_price");
    await prices(me, { BBB: "100" });
    await submit(me, buyDraft());
  });

  test("15% 줄어든 동안에는 새로 살 수 없다", async () => {
    const me = await company(db, "10000");
    await hold(me, "BBB", "50", "100");
    await prices(me, { BBB: "70" });
    await expectCode(submit(me, buyDraft({ amount_usd: "100" })), "buying_blocked");
  });

  test("보유 메모가 없는 종목은 더 살 수 없다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "1", "100");
    await expectCode(submit(me, buyDraft({ amount_usd: "100" })), "holding_memo_required");
    await expectCode(rpc(me.db, "save_holding_memo", { p_ticker: "AAA", p_memo: { ...holdingMemo, reasons: ["하나"] } }), "incomplete");
    await rpc(me.db, "save_holding_memo", { p_ticker: "aaa", p_memo: holdingMemo });
    await submit(me, buyDraft({ amount_usd: "100" }));
  });

  test("쓰다 만 숫자도 임시 저장된다", async () => {
    const me = await company(db, "10000");
    const id = randomUUID();
    const saved = await rpc(me.db, "save_draft", { p_id: id, p_draft: { side: "buy", amount_usd: "12." } });
    const { rows: [row] } = await db.admin.query("select to_jsonb(updated_at) as at from proposals where id = $1", [id]);
    expect(saved).toBe(row.at);
    await expectCode(rpc(me.db, "submit_proposal", { p_id: id }), "incomplete");
  });

  test("남의 결재서 번호로 저장할 수 없다", async () => {
    const [me, other] = [await company(db, "10000"), await company(db, "10000")];
    const id = await submit(me, buyDraft());
    await expectCode(rpc(other.db, "save_draft", { p_id: id, p_draft: buyDraft() }), "invalid_input");
    await expectCode(approve(other, id), "invalid_input");
  });
});

describe("매도 결재", () => {
  test("미리 정한 조건이면 바로, 아니면 24시간 뒤에 승인된다", async () => {
    const me = await company(db, "10000");
    const bought = await approved(db, me, buyDraft());
    await hold(me, "AAA", "10", "100", bought);
    const [condition] = (await status(me)).exit_conditions.AAA;
    expect(condition.text).toBe("2분기 연속 매출 감소");
    const now = await submit(me, sellDraft({ quantity: "4", exit_condition_id: condition.id }));
    expect((await approve(me, now)).status).toBe("approved");
    await expectCode(approve(me, await submit(me, sellDraft({ quantity: "6" }))), "not_matured");
  });

  test("없는 매도 조건은 고를 수 없다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "10", "100");
    await expectCode(submit(me, sellDraft({ exit_condition_id: "c9" })), "invalid_input");
  });

  test("보유 수량을 소수점까지 검사하고 승인된 매도 수량을 뺀다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "10", "100");
    await expectCode(submit(me, sellDraft({ quantity: "10.000001" })), "insufficient_shares");
    await approved(db, me, sellDraft({ quantity: "7" }));
    await expectCode(submit(me, sellDraft({ quantity: "3.1" })), "insufficient_shares");
    await submit(me, sellDraft({ quantity: "3" }));
  });

  test("이유가 비면 반려된다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "10", "100");
    await expectCode(submit(me, sellDraft({ memo: {} })), "incomplete");
  });

  test("매수가 막혀 있어도 매도는 할 수 있다", async () => {
    const me = await company(db, "10000");
    await hold(me, "AAA", "50", "100");
    await prices(me, { AAA: "50" });
    await submit(me, sellDraft());
  });
});

describe("마무리", () => {
  test("반려, 철회, 체결 완료는 알맞은 상태에서만 된다", async () => {
    const me = await company(db, "10000");
    const close = (p_id: string, p_action: string) => rpc(me.db, "close_proposal", { p_id, p_action, p_note: "정리" });
    const a = await submit(me, buyDraft());
    await expectCode(close(a, "filled"), "wrong_status");
    expect((await close(a, "reject")).status).toBe("rejected");
    await expectCode(close(a, "withdraw"), "wrong_status");
    const b = await approved(db, me, buyDraft());
    await expectCode(close(b, "filled"), "wrong_status"); // 연결된 매매가 없음
    expect((await close(b, "withdraw")).status).toBe("withdrawn");
    const c = await approved(db, me, buyDraft());
    await hold(me, "AAA", "1", "100", c);
    await expectCode(close(c, "withdraw"), "wrong_status"); // 이미 일부 체결
    expect((await close(c, "filled")).status).toBe("filled");
    const log = await db.admin.query("select kind from proposal_events where proposal_id = $1 order by id", [c]);
    expect(log.rows.map((r) => r.kind)).toEqual(["submit", "approve", "filled"]);
  });
});
