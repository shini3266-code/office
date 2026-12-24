import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import {
  approved, broker, closeMonth, company, deposit, flow, followUp, foundedAt, inherit, points, prices, reviewTrade, sellDraft, setGoals,
  trade, withdraw,
} from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const DEC = "2026-12-01", JAN = "2027-01-01", FEB = "2027-02-01";
const IN_JAN = "2027-01-05T03:00:00Z", IN_FEB = "2027-02-05T03:00:00Z", IN_MAR = "2027-03-05T03:00:00Z";

/** 12월에 창업하고 목표까지 정한 회사 */
async function ready(cash = "10000"): Promise<User> {
  const me = await company(db, cash);
  await foundedAt(db, me, "2026-12-10T00:00:00+09:00");
  await setGoals(me);
  return me;
}
/** 결재를 거친 매도. 사고가 아니다. */
async function cleanSell(me: User, quantity = "1") {
  const p = await approved(db, me, sellDraft({ ticker: "HHH", quantity }));
  return trade(me, { kind: "sell", ticker: "HHH", quantity, proposal_id: p });
}
const hold = (me: User, quantity = "20") => inherit(me, [{ ticker: "HHH", quantity, avg_cost: "90", price: "100" }]);
const growth = async (u: User) => (await db.admin.query("select * from growth where user_id = $1", [u.id])).rows[0];
const promotions = async (u: User) => (await db.admin.query("select * from promotions where user_id = $1", [u.id])).rows;
const forceWindow = (open: boolean) => db.admin.query(
  `create or replace function public.is_rule_window(ts timestamptz) returns boolean
   language sql immutable set search_path = '' as 'select ${open}'`);

test("목표는 낮은 순서로 하나씩, 지금 순자산보다 커야 한다", async () => {
  const me = await company(db, "10000");
  await expectCode(setGoals(me, "50000", "20000", "100000"), "goals_order");
  await expectCode(setGoals(me, "20000", "20000", "100000"), "goals_order");
  await expectCode(setGoals(me, "10000", "50000", "100000"), "goals_order");
  await expectCode(setGoals(me, "abc"), "invalid_input");
  await setGoals(me, "10000.01");
});

test("목표는 처음 한 번은 언제든, 그 뒤에는 분기 첫 7일에만 바꾼다", async () => {
  const me = await company(db, "10000");
  await foundedAt(db, me, "2026-12-10T00:00:00+09:00");
  await forceWindow(false);
  await setGoals(me);
  await expectCode(setGoals(me, "30000"), "rules_window_closed");
  await deposit(me, "15000");
  await closeMonth(db, me, DEC, IN_JAN);
  await forceWindow(true);
  await expectCode(setGoals(me, "30000"), "goals_order"); // 이미 이룬 목표
  await expectCode(setGoals(me, "20000", "25000", "100000"), "goals_order");
  await setGoals(me, "20000", "60000", "120000");
  expect(await growth(me)).toMatchObject({ goal_office: "20000", goal_floor: "60000", goal_hq: "120000", building: 1 });
});

test("목표가 없으면 결산할 수 없다", async () => {
  const me = await company(db, "10000");
  await foundedAt(db, me, "2026-12-10T00:00:00+09:00");
  await expectCode(closeMonth(db, me, DEC, IN_JAN), "goals_required");
});

test("매매가 없는 달도 만점이다", async () => {
  const c = await closeMonth(db, await ready(), DEC, IN_JAN);
  expect(points(c)).toEqual([40, 30, 30]);
  expect(c).toMatchObject({ month: DEC, equity: 10000, cash: 10000, net_deposits: 10000, building: 0, note: "차분한 한 달", mismatch_note: null });
});

test("한 줄 기록이 비면 결산할 수 없다", async () => {
  await expectCode(closeMonth(db, await ready(), DEC, IN_JAN, { note: " " }), "invalid_input");
});

test("쓰지 않은 복기가 하나라도 있으면 복기 점수만 없다", async () => {
  const [none, half, all] = [await ready(), await ready(), await ready()];
  for (const u of [none, half, all]) {
    await hold(u);
    const [a, b] = [await cleanSell(u), await cleanSell(u)];
    if (u !== none) await reviewTrade(u, a.id);
    if (u === all) await reviewTrade(u, b.id);
  }
  expect(points(await closeMonth(db, none, DEC, IN_JAN))).toEqual([40, 0, 30]);
  expect(points(await closeMonth(db, half, DEC, IN_JAN))).toEqual([40, 0, 30]);
  expect(points(await closeMonth(db, all, DEC, IN_JAN))).toEqual([40, 30, 30]);
});

test("사고가 있어도 재발 방지책을 쓰면 무사고와 같다", async () => {
  const [skipped, written] = [await ready(), await ready()];
  await trade(skipped, { accident_note: "x" });
  await followUp(written, (await trade(written, { accident_note: "x" })).id);
  expect(points(await closeMonth(db, skipped, DEC, IN_JAN))).toEqual([40, 30, 0]);
  expect(points(await closeMonth(db, written, DEC, IN_JAN))).toEqual([40, 30, 30]);
});

test("결재 없는 매도는 복기와 재발 방지책이 모두 필요하다", async () => {
  const me = await ready();
  await hold(me);
  const t = await trade(me, { kind: "sell", ticker: "HHH", accident_note: "x" });
  await reviewTrade(me, t.id);
  expect(points(await closeMonth(db, me, DEC, IN_JAN))).toEqual([40, 30, 0]);
});

test("취소한 매매는 할 일에서 빠지고, 결산 뒤에 취소해도 점수는 그대로다", async () => {
  const me = await ready();
  const t = await trade(me, { accident_note: "x" });
  await rpc(me.db, "cancel_trade", { p_id: t.id, p_reason: "오타" });
  expect(points(await closeMonth(db, me, DEC, IN_JAN))).toEqual([40, 30, 30]);
  const later = await trade(me, { accident_note: "x" });
  const c = await closeMonth(db, me, JAN, IN_FEB);
  await rpc(me.db, "cancel_trade", { p_id: later.id, p_reason: "오타" });
  const saved = (await db.admin.query("select * from month_closings where id = $1", [c.id])).rows[0];
  expect(points(saved)).toEqual([40, 30, 0]);
});

test("매매를 많이 해도 100점을 넘지 않는다", async () => {
  const me = await ready();
  await hold(me);
  for (let i = 0; i < 10; i += 1) await reviewTrade(me, (await cleanSell(me)).id);
  expect(points(await closeMonth(db, me, DEC, IN_JAN)).reduce((a, b) => a + b)).toBe(100);
});

test("결산 뒤에 적은 매도는 다음 결산의 할 일이 된다", async () => {
  const me = await ready();
  await hold(me);
  expect(points(await closeMonth(db, me, DEC, IN_JAN))).toEqual([40, 30, 30]);
  const t = await cleanSell(me);
  const todo = await db.admin.query("select public._to_review($1) as id", [me.id]);
  expect(todo.rows.map((r) => Number(r.id))).toEqual([Number(t.id)]);
  expect(points(await closeMonth(db, me, JAN, IN_FEB))).toEqual([40, 0, 30]);
  expect((await db.admin.query("select public._to_review($1) as id", [me.id])).rows).toEqual([]);
});

test("서울 시각으로 달을 가른다", async () => {
  const me = await company(db, "10000");
  await foundedAt(db, me, "2026-12-31T15:00:00Z"); // 서울 1월 1일
  await setGoals(me);
  await expectCode(closeMonth(db, me, JAN, "2027-01-31T14:59:59Z"), "closing_window");
  expect((await closeMonth(db, me, JAN, "2027-01-31T15:00:00Z")).month).toBe(JAN);
});

test("지난달만 결산할 수 있다", async () => {
  const me = await ready();
  for (const [month, now] of [[DEC, IN_FEB], [JAN, IN_JAN], ["2026-11-01", "2026-12-20T00:00:00Z"], ["2027-01-02", IN_FEB]])
    await expectCode(closeMonth(db, me, month, now), "closing_window");
  expect((await closeMonth(db, me, JAN, IN_FEB)).month).toBe(JAN); // 12월을 놓쳐도 1월은 된다
});

test("같은 달을 두 기기에서 동시에 결산해도 한 줄이다", async () => {
  const me = await company(db, "10000");
  const seoul = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const last = new Date(`${seoul.slice(0, 7)}-01T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() - 1);
  const p_month = last.toISOString().slice(0, 10);
  await foundedAt(db, me, `${p_month}T00:00:00+09:00`);
  await setGoals(me);
  const second = await db.as(me.id);
  const p_input = { ...(await broker(me)), note: "x" };
  const [a, b] = await Promise.all([me.db, second].map((c) => rpc(c, "close_month", { p_month, p_input })));
  expect(a.id).toBe(b.id);
  expect(await promotions(me)).toHaveLength(1);
});

test("잔고가 다르면 이유가 필요하다", async () => {
  const me = await ready();
  await hold(me);
  const same = await broker(me);
  for (const over of [
    { cash: "10000.01" }, { holdings: [{ ticker: "HHH", quantity: "19" }] }, { holdings: [] },
    { holdings: [...same.holdings, { ticker: "ZZZ", quantity: "1" }] },
  ]) await expectCode(closeMonth(db, me, DEC, IN_JAN, over), "incomplete");
  for (const over of [{ cash: "-1" }, { cash: "1.001" }, { holdings: [...same.holdings, ...same.holdings] }, { holdings: null }])
    await expectCode(closeMonth(db, me, DEC, IN_JAN, over), "invalid_input");
  const c = await closeMonth(db, me, DEC, IN_JAN, { cash: "9000", mismatch_note: "환전 중인 돈" });
  expect([c.mismatch_note, c.broker.cash]).toEqual(["환전 중인 돈", "9000"]);
});

test("소수점 뒤 0이 달라도 같은 수량이다", async () => {
  const me = await ready();
  await hold(me, "1.5");
  const c = await closeMonth(db, me, DEC, IN_JAN, { cash: "10000", holdings: [{ ticker: "hhh", quantity: "1.500" }], mismatch_note: "쓸데없음" });
  expect(c.mismatch_note).toBeNull();
});

test("오래된 현재가로는 결산할 수 없다", async () => {
  const me = await ready();
  await hold(me);
  await db.admin.query("update prices set price_date = '2026-12-20' where user_id = $1", [me.id]);
  await expectCode(closeMonth(db, me, DEC, IN_JAN, {}, false), "stale_price");
});

test("건물은 결산할 때만 커지고 줄지 않는다", async () => {
  const me = await ready();
  await hold(me, "100");
  expect((await growth(me)).building).toBe(0); // 이미 20000이지만 결산 전이다
  expect((await closeMonth(db, me, DEC, IN_JAN)).building).toBe(1); // 목표와 정확히 같다
  await prices(me, { HHH: "10" });
  await withdraw(me, "10000");
  expect((await closeMonth(db, me, JAN, IN_FEB)).building).toBe(1);
  await prices(me, { HHH: "5000" });
  expect((await closeMonth(db, me, FEB, IN_MAR)).building).toBe(3); // 한 번에 여러 단계
});

test("넣은 돈에 승계 종목은 들어가고 배당은 들어가지 않는다", async () => {
  const me = await ready();
  await hold(me); // 등록할 때 2000
  await flow(me, "dividend", "50");
  await withdraw(me, "1000");
  await prices(me, { HHH: "150" });
  expect(await closeMonth(db, me, DEC, IN_JAN)).toMatchObject({ net_deposits: 11000, equity: 12050 });
});

test("첫 결산만 승진 하나를 남긴다", async () => {
  const me = await ready();
  await closeMonth(db, me, DEC, IN_JAN);
  await closeMonth(db, me, JAN, IN_FEB);
  expect(await promotions(me)).toMatchObject([{ source: "first_closing", room_id: null }]);
});

test("복기와 재발 방지책은 내 매매에만, 맞는 종류에만 쓴다", async () => {
  const [me, other] = [await ready(), await ready()];
  await hold(me);
  const sell = await cleanSell(me);
  const buy = await trade(me, { accident_note: "x" });
  await expectCode(reviewTrade(other, sell.id), "invalid_input");
  await expectCode(reviewTrade(me, buy.id), "invalid_input");
  await expectCode(followUp(other, buy.id), "invalid_input");
  await expectCode(followUp(me, sell.id), "invalid_input");
  await expectCode(followUp(me, buy.id, " "), "invalid_input");
  for (const bad of [{ premise: "maybe" }, { tag: "x" }, { lesson: "" }, { followed_plan: "네" }, { followed_plan: null }])
    await expectCode(reviewTrade(me, sell.id, bad), "invalid_input");
  await reviewTrade(me, sell.id);
  await reviewTrade(me, sell.id, { lesson: "고쳐 씀" });
  expect((await db.admin.query("select lesson from trade_reviews where trade_id = $1", [sell.id])).rows).toEqual([{ lesson: "고쳐 씀" }]);
});
