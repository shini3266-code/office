import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db } from "./harness";
import { ago, approve, approved, buyDraft, company, correct, deposit, flow, inherit, nyDate, prices, sellDraft, split, status, submit, trade, voidPrices, withdraw } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const cancel = (u: { db: any }, p_id: string) => rpc(u.db, "cancel_trade", { p_id, p_reason: "잘못 입력" });
const statusOf = async (id: string) => (await db.admin.query("select status from proposals where id = $1", [id])).rows[0].status;

describe("승인과 사고", () => {
  test("승인 범위 안의 매매는 사고가 아니고 현금과 보유가 바뀐다", async () => {
    const me = await company(db, "10000");
    const id = await approved(db, me, buyDraft());
    const t = await trade(me, { proposal_id: id, quantity: "10", price: "100", fee: "1.5", tax: "0.03" });
    expect(t.accident_codes).toEqual([]);
    const s = await status(me);
    expect(s).toMatchObject({ cash: "8998.47", equity: "9998.47", nav: "999.847000", available_cash: "8998.47" });
    expect(s.positions[0]).toMatchObject({ ticker: "AAA", quantity: "10", avg_cost: "100" });
  });

  test("결재 없는 매매도 저장되고 사고로 표시되며, 사유가 없으면 사유를 요구한다", async () => {
    const me = await company(db, "10000");
    await expectCode(trade(me, {}), "incomplete");
    const t = await trade(me, { accident_note: "급등해서 따라 샀다" });
    expect([t.accident_codes, t.accident_note]).toEqual([["no_approval"], "급등해서 따라 샀다"]);
  });

  test("나눠 체결한 합계로 금액 초과를 판단하고, 최고 단가 초과도 표시한다", async () => {
    const me = await company(db, "10000");
    const id = await approved(db, me, buyDraft());
    await trade(me, { proposal_id: id, quantity: "6" });
    expect((await trade(me, { proposal_id: id, quantity: "5", accident_note: "더 샀다" })).accident_codes).toEqual(["over_amount"]);
    const id2 = await approved(db, me, buyDraft({ ticker: "BBB" }));
    expect((await trade(me, { proposal_id: id2, ticker: "BBB", price: "100.01", accident_note: "x" })).accident_codes).toEqual(["over_price"]);
  });

  test("승인 전과 만료 뒤의 체결은 뉴욕 날짜로 판단한다", async () => {
    const me = await company(db, "10000");
    const id = await approved(db, me, buyDraft());
    expect((await trade(me, { proposal_id: id, trade_date: nyDate(1), accident_note: "x" })).accident_codes).toEqual(["before_approval"]);
    await db.admin.query("update proposals set approved_at = approved_at - interval '9 days', expires_at = expires_at - interval '9 days' where id = $1", [id]);
    expect((await trade(me, { proposal_id: id, trade_date: nyDate(2) })).accident_codes).toEqual([]);
    expect((await trade(me, { proposal_id: id, accident_note: "x" })).accident_codes).toEqual(["expired"]);
  });

  test("승인되지 않았거나 종목, 방향이 다른 결재서에는 연결할 수 없다", async () => {
    const me = await company(db, "10000");
    const waiting = await submit(me, buyDraft());
    await expectCode(trade(me, { proposal_id: waiting }), "wrong_status");
    const id = await approved(db, me, buyDraft());
    await expectCode(trade(me, { proposal_id: id, ticker: "BBB" }), "invalid_input");
    const other = await company(db, "10000");
    await expectCode(trade(other, { proposal_id: id }), "invalid_input");
  });

  test("매도 수량이 승인보다 많으면 사고다", async () => {
    const me = await company(db);
    await inherit(me, [{ ticker: "AAA", quantity: "10", avg_cost: "50", price: "100" }]);
    const id = await approved(db, me, sellDraft({ quantity: "4" }));
    expect((await trade(me, { kind: "sell", proposal_id: id, quantity: "5", accident_note: "x" })).accident_codes).toEqual(["over_amount"]);
    expect((await status(me)).cash).toBe("500.00");
  });
});

describe("입력 확인", () => {
  test("기록된 현금보다 큰 매수는 입금 기록을 먼저 요구한다", async () => {
    const me = await company(db, "100");
    await expectCode(trade(me, { quantity: "2", accident_note: "x" }), "cash_record_missing");
    await deposit(me, "100");
    await trade(me, { quantity: "2", accident_note: "x" });
  });

  test("보유보다 많이 팔 수 없다", async () => {
    const me = await company(db, "1000");
    await expectCode(trade(me, { kind: "sell", accident_note: "x" }), "insufficient_shares");
  });

  test.each([[{ trade_date: "2999-01-01" }], [{ quantity: "0" }], [{ price: "-1" }], [{ kind: "short" }], [{ fee: "0.001" }]])(
    "잘못된 매매는 거절한다: %j", async (bad) => {
      const me = await company(db, "1000");
      await expectCode(trade(me, { accident_note: "x", ...bad }), "invalid_input");
    });

  test("같은 요청을 두 번 보내도 한 건이다", async () => {
    const me = await company(db, "1000");
    const second = { id: me.id, db: await db.as(me.id) };
    const r = randomUUID();
    const [a, b] = await Promise.all([trade(me, { accident_note: "x" }, r), trade(second, { accident_note: "x" }, r)]);
    expect(a.id).toBe(b.id);
    expect((await status(me)).cash).toBe("900.00");
  });
});

describe("승계 종목", () => {
  test("현물 입금으로 보아 기준가 1000에서 시작하고 현금은 그대로다", async () => {
    const me = await company(db, "1000");
    const r = randomUUID();
    const list = [
      { ticker: "aaa", quantity: "3.5", avg_cost: "50", price: "100" },
      { ticker: "BBB", quantity: "1", avg_cost: "400", price: "200" },
    ];
    await inherit(me, list, r);
    await inherit(me, list, r);
    expect(await status(me)).toMatchObject({ cash: "1000.00", equity: "1550.00", nav: "1000.000000", drawdown_pct: "0.00" });
    await expectCode(submit(me, buyDraft({ amount_usd: "10" })), "holding_memo_required");
  });
});

describe("분할", () => {
  test("10대 1 분할 뒤에도 평가액과 기준가가 같다", async () => {
    const me = await company(db);
    await inherit(me, [{ ticker: "AAA", quantity: "10", avg_cost: "50", price: "100" }]);
    const a = await status(me);
    await split(me, "AAA", 10, 1, "10");
    const b = await status(me);
    expect([b.equity, b.nav, b.all_time_peak]).toEqual([a.equity, a.nav, a.all_time_peak]);
    expect(b.positions[0]).toMatchObject({ quantity: "100", price: "10", avg_cost: "5" });
  });

  test("3주를 1주로 합치는 병합도 된다", async () => {
    const me = await company(db);
    await inherit(me, [{ ticker: "AAA", quantity: "30", avg_cost: "1", price: "2" }]);
    await split(me, "AAA", 1, 3, "6");
    expect((await status(me)).positions[0]).toMatchObject({ quantity: "10", avg_cost: "3", value: "60.00" });
  });

  test("분할 전 가격으로 쓴 결재서는 되돌린다", async () => {
    const me = await company(db, "10000", { max_position_pct: 50 });
    const done = await approved(db, me, buyDraft());
    await trade(me, { proposal_id: done, quantity: "1", trade_date: nyDate(1), accident_note: "x" });
    const open = await approved(db, me, buyDraft({ amount_usd: "10" }));
    const waiting = await submit(me, buyDraft({ amount_usd: "10" }));
    await split(me, "AAA", 2, 1, "50");
    expect([await statusOf(done), await statusOf(open), await statusOf(waiting)]).toEqual(["filled", "withdrawn", "draft"]);
  });

  test("분할보다 앞선 매매는 넣거나 취소할 수 없다", async () => {
    const me = await company(db, "1000");
    const first = await trade(me, { quantity: "2", trade_date: nyDate(3), accident_note: "x" });
    await split(me, "AAA", 2, 1, "50", nyDate(1));
    await expectCode(trade(me, { trade_date: nyDate(2), accident_note: "x" }), "has_later_records");
    await expectCode(cancel(me, first.id), "has_later_records");
    await trade(me, { trade_date: nyDate(), price: "50", accident_note: "x" });
    expect((await status(me)).positions[0].quantity).toBe("5");
  });

  test("분할한 날의 매매는 이미 분할된 수량이라 분할을 먼저 기록해야 한다", async () => {
    const me = await company(db, "10000");
    await trade(me, { quantity: "10", trade_date: nyDate(3), accident_note: "x" });
    const late = await trade(me, { quantity: "5", price: "10", accident_note: "x" });
    await expectCode(split(me, "AAA", 10, 1, "10"), "has_later_records");
    await cancel(me, late.id);
    await split(me, "AAA", 10, 1, "10");
    await trade(me, { quantity: "5", price: "10", accident_note: "x" });
    expect((await status(me)).positions[0].quantity).toBe("105");
    expect(await status(me)).toMatchObject({ equity: "10000.00", all_time_peak: "1000.000000" });
  });

  test("보유하지 않은 종목은 분할할 수 없다", async () => {
    const me = await company(db, "1000");
    await expectCode(split(me, "AAA", 2, 1, "50"), "insufficient_shares");
  });
});

describe("취소", () => {
  test("단가를 잘못 넣은 매매를 취소하면 가짜 최고점도 사라진다", async () => {
    const me = await company(db);
    await inherit(me, [{ ticker: "AAA", quantity: "10", avg_cost: "100", price: "100" }]);
    await deposit(me, "5000");
    const typo = await trade(me, { price: "1000", accident_note: "x" });
    expect(Number((await status(me)).all_time_peak)).toBeGreaterThan(1500);
    await cancel(me, typo.id);
    expect(await status(me)).toMatchObject({ all_time_peak: "1000.000000", equity: "6000.00", buy_blocked: false });
    await expectCode(cancel(me, typo.id), "wrong_status");
  });

  test("단가 오타 뒤에 입금했어도 취소하면 가짜 최고점이 남지 않는다", async () => {
    const me = await company(db, "5000");
    await inherit(me, [{ ticker: "AAA", quantity: "10", avg_cost: "100", price: "100" }]);
    const typo = await trade(me, { price: "1000", accident_note: "x" });
    await deposit(me, "3000");
    await cancel(me, typo.id);
    expect(await status(me)).toMatchObject({ equity: "9000.00", nav: "1000.000000", all_time_peak: "1000.000000" });
  });

  test("함께 등록한 승계 종목 하나만 취소해도 나머지는 그대로다", async () => {
    const me = await company(db, "1000");
    await inherit(me, [{ ticker: "AAA", quantity: "1", avg_cost: "1", price: "500" }, { ticker: "BBB", quantity: "1", avg_cost: "1", price: "300" }]);
    await deposit(me, "200");
    const { rows } = await db.admin.query("select id from trades where user_id = $1 and ticker = 'AAA'", [me.id]);
    await cancel(me, rows[0].id);
    expect(await status(me)).toMatchObject({ equity: "1500.00", nav: "1000.000000", all_time_peak: "1000.000000" });
    await prices(me, { BBB: "450" });
    expect((await status(me)).nav).toBe("1100.000000");
  });

  test("이미 판 수량의 매수 기록이나 이미 쓴 매도 대금은 취소할 수 없다", async () => {
    const me = await company(db, "100");
    const buy = await trade(me, { accident_note: "x" });
    const sell = await trade(me, { kind: "sell", accident_note: "x" });
    await expectCode(cancel(me, buy.id), "insufficient_shares");
    await trade(me, { ticker: "BBB", accident_note: "x" });
    await expectCode(cancel(me, sell.id), "insufficient_cash");
  });

  test("체결 완료한 결재서의 매매를 취소하면 다시 승인됨으로 돌아간다", async () => {
    const me = await company(db, "10000");
    const id = await approved(db, me, buyDraft());
    const t = await trade(me, { proposal_id: id });
    await rpc(me.db, "close_proposal", { p_id: id, p_action: "filled", p_note: "" });
    await cancel(me, t.id);
    expect(await statusOf(id)).toBe("approved");
  });
});

test("창업부터 조건 매도까지 한 바퀴", async () => {
  const me = await company(db, "10000");
  const id = await submit(me, buyDraft());
  await ago(db, id, "24 hours");
  await approve(me, id);
  await trade(me, { proposal_id: id, quantity: "10", price: "99" });
  await prices(me, { AAA: "80" });
  const { exit_conditions } = await status(me);
  const out = await submit(me, sellDraft({ exit_condition_id: exit_conditions.AAA[0].id }));
  await approve(me, out);
  await trade(me, { kind: "sell", proposal_id: out, quantity: "10", price: "80" });
  expect(await status(me)).toMatchObject({ cash: "9810.00", equity: "9810.00", positions: [], nav: "981.000000" });
});

test("오타를 섞었다가 고친 기록은 처음부터 맞게 적은 기록과 같다", async () => {
  let seed = 7;
  const rand = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let round = 0; round < 4; round += 1) {
    const [messy, clean] = [await company(db), await company(db)];
    const both = [messy, clean];
    const undo: (() => Promise<unknown>)[] = [];
    const first = await deposit(messy, "9000");
    await deposit(clean, "10000");
    undo.push(() => correct(messy, first.id, "10000"));
    for (const u of both) await inherit(u, [{ ticker: "HHH", quantity: "3", avg_cost: "90", price: "120" }]);
    for (let i = 0; i < 14; i += 1) {
      const price = String(80 + rand(60));
      const amount = String(50 + rand(300));
      const step = rand(5);
      for (const u of both) {
        if (step === 0) await deposit(u, amount);
        if (step === 1) await withdraw(u, amount);
        if (step === 2) await flow(u, "dividend", amount);
        if (step === 3) await trade(u, { price, quantity: "2", accident_note: "x" });
        if (step === 4) await prices(u, { HHH: price });
      }
      const typo = rand(4); // 아래는 잘못 적은 기록이라 나중에 취소한다
      if (typo === 0) { const f = await deposit(messy, amount); undo.push(() => rpc(messy.db, "cancel_cash_flow", { p_id: f.id, p_reason: "x" })); }
      if (typo === 1) { const t = await trade(messy, { price: "1000", accident_note: "x" }); undo.push(() => cancel(messy, t.id)); }
      if (typo === 2) {
        await prices(messy, { HHH: "9999" });
        const { batch_id } = (await status(messy)).price_entries[0];
        undo.push(() => voidPrices(messy, batch_id));
      }
    }
    while (undo.length) await undo.splice(rand(undo.length), 1)[0]();
    const [a, b] = [await status(messy), await status(clean)];
    expect({ ...a, price_entries: 0 }).toEqual({ ...b, price_entries: 0 });
  }
});
