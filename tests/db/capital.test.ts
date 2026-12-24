import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { company, correct, deposit, flow, inherit, nyDate, prices, status, trade, voidPrices, withdraw } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const holding = (u: User, ticker: string, quantity: string, price: string) => inherit(u, [{ ticker, quantity, avg_cost: price, price }]);

test("입금과 출금은 기준가를 바꾸지 않는다", async () => {
  const me = await company(db, "10000");
  expect((await status(me)).nav).toBe("1000.000000");
  await deposit(me, "5000");
  await withdraw(me, "3000");
  expect(await status(me)).toMatchObject({ nav: "1000.000000", cash: "12000.00", equity: "12000.00", drawdown_pct: "0.00" });
});

test("평가액이 변한 뒤에 입금해도 기준가는 그대로다", async () => {
  const me = await company(db);
  await holding(me, "AAA", "100", "100");
  await prices(me, { AAA: "93" });
  await deposit(me, "3333.33");
  expect(await status(me)).toMatchObject({ nav: "930.000000", drawdown_pct: "7.00", equity: "12633.33" });
});

test("배당은 기준가를 올린다", async () => {
  const me = await company(db, "1000");
  await flow(me, "dividend", "10");
  expect(await status(me)).toMatchObject({ nav: "1010.000000", cash: "1010.00" });
});

test("현금보다 많이 출금할 수 없고 전액 출금 뒤 다시 입금할 수 있다", async () => {
  const me = await company(db, "100");
  await expectCode(withdraw(me, "100.01"), "insufficient_cash");
  await withdraw(me, "100");
  expect(await status(me)).toMatchObject({ equity: "0.00", buy_blocked: false });
  await deposit(me, "70");
  expect(await status(me)).toMatchObject({ equity: "70.00", nav: "1000.000000", drawdown_pct: "0.00" });
});

test("15% 줄면 매수가 멈추고 점검서를 쓰면 풀린다", async () => {
  const me = await company(db);
  await holding(me, "AAA", "100", "100");
  await prices(me, { AAA: "85.01" });
  expect(await status(me)).toMatchObject({ drawdown_pct: "14.99", buy_blocked: false });
  await prices(me, { AAA: "85" });
  expect(await status(me)).toMatchObject({ drawdown_pct: "15.00", buy_blocked: true });
  await expectCode(rpc(me.db, "file_drawdown_review", { p_body: "  " }), "invalid_input");
  await rpc(me.db, "file_drawdown_review", { p_body: "한 종목에 몰았다" });
  expect(await status(me)).toMatchObject({
    drawdown_pct: "0.00", buy_blocked: false, peak: "850.000000", all_time_peak: "1000.000000",
  });
});

test("현재가 오타를 취소하면 가짜 최고점도 사라진다", async () => {
  const me = await company(db);
  await holding(me, "AAA", "100", "100");
  await prices(me, { AAA: "10000" });
  await voidPrices(me);
  expect(await status(me)).toMatchObject({ all_time_peak: "1000.000000", equity: "10000.00", buy_blocked: false });
});

test("현재가 오타 뒤에 다른 기록이 이어져도 취소하면 가짜 최고점이 사라진다", async () => {
  const me = await company(db);
  await holding(me, "AAA", "100", "12.5");
  await prices(me, { AAA: "1250" });
  const typo = (await status(me)).price_entries[0];
  expect(typo).toMatchObject({ price_date: nyDate(), prices: [{ ticker: "AAA", price: "1250" }] });
  await deposit(me, "250");
  await prices(me, { AAA: "13" });
  expect((await status(me)).buy_blocked).toBe(true);
  await voidPrices(me, typo.batch_id);
  // 1250달러에 250달러를 더해 1.25좌, 0.25좌. 평가액 1550달러
  expect(await status(me)).toMatchObject({ equity: "1550.00", nav: "1033.333333", all_time_peak: "1033.333333", buy_blocked: false });
  await expectCode(voidPrices(me, typo.batch_id), "wrong_status");
  await expectCode(voidPrices(await company(db), typo.batch_id), "wrong_status");
});

test("점검서의 기준이 된 현재가를 취소하면 그 앞 기록이 새 기준이 된다", async () => {
  const me = await company(db);
  await holding(me, "AAA", "100", "100");
  await prices(me, { AAA: "10" });
  await rpc(me.db, "file_drawdown_review", { p_body: "오타인 줄 몰랐다" });
  await voidPrices(me);
  expect(await status(me)).toMatchObject({ nav: "1000.000000", peak: "1000.000000", drawdown_pct: "0.00" });
  await prices(me, { AAA: "80" });
  expect(await status(me)).toMatchObject({ drawdown_pct: "20.00", buy_blocked: true });
});

test("이미 쓴 입금도 금액을 고칠 수 있고, 기준가는 처음부터 맞게 넣은 것과 같다", async () => {
  const run = async (first: string) => {
    const me = await company(db);
    const f = await flow(me, "deposit", first, { krw_amount: "14700000" });
    await trade(me, { quantity: "50", accident_note: "x" });
    await prices(me, { AAA: "80" });
    await deposit(me, "1000");
    await prices(me, { AAA: "90" });
    return { me, f };
  };
  const wrong = await run("10000");
  await correct(wrong.me, wrong.f.id, "10500");
  const right = await run("10500");
  const [a, b] = [await status(wrong.me), await status(right.me)];
  expect({ ...a, price_entries: 0 }).toEqual({ ...b, price_entries: 0 });
  const { rows } = await db.admin.query("select usd_amount, fx_rate, corrections from cash_flows where id = $1", [wrong.f.id]);
  expect(rows[0]).toMatchObject({ usd_amount: "10500", fx_rate: "1400.0000", corrections: [{ usd_amount: "10000", reason: "금액 오타" }] });
  await expectCode(correct(wrong.me, wrong.f.id, "100"), "insufficient_cash");
  await expectCode(correct(wrong.me, wrong.f.id, "0"), "invalid_input");
  await expectCode(correct(right.me, wrong.f.id, "5"), "wrong_status");
});

test("쓴 돈의 입금 기록을 새 입금으로 바꿔치기할 수 없다", async () => {
  const me = await company(db);
  const first = await deposit(me, "10000");
  await trade(me, { quantity: "50", accident_note: "x" });
  await deposit(me, "10500");
  await expectCode(rpc(me.db, "cancel_cash_flow", { p_id: first.id, p_reason: "바꾸기" }), "insufficient_cash");
  expect(await status(me)).toMatchObject({ cash: "15500.00", nav: "1000.000000" });
});

test("전액 출금했다가 다시 시작한 기록도 고칠 수 있다", async () => {
  const me = await company(db);
  const first = await deposit(me, "100");
  await withdraw(me, "100");
  await deposit(me, "70");
  await flow(me, "dividend", "7");
  await correct(me, first.id, "130");
  expect(await status(me)).toMatchObject({ equity: "107.00", nav: "1070.000000", drawdown_pct: "0.00" });
});

test("환율만 바뀌면 비중과 감소율은 그대로다", async () => {
  const me = await company(db, "1000");
  await holding(me, "AAA", "10", "100");
  await rpc(me.db, "record_fx_rate", { p_rate: "1300", p_date: nyDate() });
  const a = await status(me);
  await rpc(me.db, "record_fx_rate", { p_rate: "1500", p_date: nyDate() });
  const b = await status(me);
  expect([b.drawdown_pct, b.positions, b.equity, b.nav]).toEqual([a.drawdown_pct, a.positions, a.equity, a.nav]);
  expect([a.equity_krw, b.equity_krw, b.fx_date]).toEqual(["2600000", "3000000", nyDate()]);
});

test("보유 현황에 비중, 한도 초과, 오래된 현재가를 표시한다", async () => {
  const me = await company(db, "900");
  await holding(me, "AAA", "1", "100");
  expect((await status(me)).positions).toEqual([{
    ticker: "AAA", quantity: "1", avg_cost: "100", price: "100", price_date: nyDate(), price_stale: false,
    value: "100.00", weight_pct: "10.00", over_limit: false,
  }]);
  await prices(me, { AAA: "101" });
  expect((await status(me)).positions[0].over_limit).toBe(true);
  await db.admin.query("update prices set price_date = $2 where user_id = $1", [me.id, nyDate(7)]);
  expect((await status(me)).positions[0].price_stale).toBe(false);
  await db.admin.query("update prices set price_date = $2 where user_id = $1", [me.id, nyDate(8)]);
  expect((await status(me)).positions[0].price_stale).toBe(true);
});

test("같은 입금 요청을 두 번 보내도 한 건이다", async () => {
  const me = await company(db);
  const id = randomUUID();
  const second = { id: me.id, db: await db.as(me.id) };
  const [a, b] = await Promise.all([flow(me, "deposit", "100", {}, id), flow(second, "deposit", "100", {}, id)]);
  expect(a.id).toBe(b.id);
  expect((await status(me)).cash).toBe("100.00");
});

test("입금을 취소하면 없던 일이 되고, 이미 쓴 돈은 취소할 수 없다", async () => {
  const me = await company(db, "1000");
  const extra = await deposit(me, "500");
  await rpc(me.db, "cancel_cash_flow", { p_id: extra.id, p_reason: "두 번 입력" });
  expect(await status(me)).toMatchObject({ cash: "1000.00", nav: "1000.000000" });
  await expectCode(rpc(me.db, "cancel_cash_flow", { p_id: extra.id, p_reason: "또" }), "wrong_status");
  const last = await deposit(me, "200");
  await withdraw(me, "1100");
  await expectCode(rpc(me.db, "cancel_cash_flow", { p_id: last.id, p_reason: "실수" }), "insufficient_cash");
});

test.each([
  [{ kind: "gift" }], [{ usd_amount: "0" }], [{ usd_amount: "-5" }], [{ usd_amount: "NaN" }],
  [{ usd_amount: "1.001" }], [{ occurred_on: "2026-02-30" }], [{ occurred_on: "2999-01-01" }],
])("잘못된 입출금은 거절한다: %j", async (bad) => {
  const me = await company(db);
  await expectCode(flow(me, "deposit", "100", bad), "invalid_input");
});

test("현재가는 0일 수 없고 티커 형식을 지켜야 한다", async () => {
  const me = await company(db);
  await expectCode(prices(me, { AAA: "0" }), "invalid_input");
  await expectCode(prices(me, { "005930": "100" }), "invalid_input");
  await expectCode(prices(me, {}), "invalid_input");
});
