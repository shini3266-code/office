import { randomUUID } from "node:crypto";
import { rpc, type Db, type User } from "./harness";

/** 뉴욕 기준 오늘에서 days일 전 */
export const nyDate = (days = 0) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

export const status = (u: User) => rpc(u.db, "company_status");
export const flow = (u: User, kind: string, usd_amount: string, extra = {}, requestId: string = randomUUID()) =>
  rpc(u.db, "record_cash_flow", { p_flow: { kind, usd_amount, occurred_on: nyDate(), ...extra }, p_request_id: requestId });
export const deposit = (u: User, usd: string) => flow(u, "deposit", usd);
export const withdraw = (u: User, usd: string) => flow(u, "withdrawal", usd);
export const prices = (u: User, map: Record<string, string>, date = nyDate(), requestId: string = randomUUID()) =>
  rpc(u.db, "record_prices", {
    p_prices: Object.entries(map).map(([ticker, price]) => ({ ticker, price })), p_price_date: date, p_request_id: requestId,
  });

export async function company(db: Db, cash?: string, rules = {}): Promise<User> {
  const u = await db.user();
  await rpc(u.db, "found_company", { p_name: "나무투자", p_rules: rules });
  if (cash) await deposit(u, cash);
  return u;
}

export const fullMemo = {
  reasons: ["현금 흐름이 꾸준하다", "점유율이 늘고 있다", "부채가 적다"],
  why_now: "실적 발표 뒤 하락", why_price: "이익 대비 싸다", why_size: "처음이라 작게",
  bear_cases: [
    { risk: "경쟁 심화", answer: "전환 비용이 높다" },
    { risk: "규제", answer: "매출 비중이 작다" },
    { risk: "경기 둔화", answer: "현금이 넉넉하다" },
  ],
  exit_conditions: [{ id: "c1", text: "2분기 연속 매출 감소" }],
  worst_loss_usd: "500", worst_impact: "자본금의 5% 감소", no_debt: true, understand: true,
};
export const buyDraft = (over: Record<string, unknown> = {}) => ({
  side: "buy", ticker: "AAA", company_name: "에이 회사", amount_usd: "1000", max_price_usd: "100", memo: fullMemo, ...over,
});
export const sellDraft = (over: Record<string, unknown> = {}) => ({
  side: "sell", ticker: "AAA", company_name: "에이 회사", quantity: "10", memo: { reason: "다른 곳에 쓸 돈" }, ...over,
});
export async function submit(u: User, draft: object, id: string = randomUUID()): Promise<string> {
  await rpc(u.db, "save_draft", { p_id: id, p_draft: draft });
  await rpc(u.db, "submit_proposal", { p_id: id });
  return id;
}
export const approve = (u: User, id: string, p_answer = "네, 같은 근거면 결재합니다") =>
  rpc(u.db, "approve_proposal", { p_id: id, p_answer });
/** 제출 시각을 과거로 옮긴다. */
export const ago = (db: Db, id: string, interval: string) => db.admin.query(
  `update proposals set submitted_at = now() - $2::interval, ready_at = now() - $2::interval + (ready_at - submitted_at) where id = $1`,
  [id, interval]);
export async function approved(db: Db, u: User, draft: object): Promise<string> {
  const id = await submit(u, draft);
  await ago(db, id, "24 hours");
  await approve(u, id);
  return id;
}

export const trade = (u: User, over: Record<string, unknown>, requestId: string = randomUUID()) =>
  rpc(u.db, "record_trade", {
    p_trade: { kind: "buy", ticker: "AAA", trade_date: nyDate(), quantity: "1", price: "100", fee: "0", tax: "0", fx_rate: "1400", ...over },
    p_request_id: requestId,
  });
export const inherit = (u: User, holdings: object[], requestId: string = randomUUID()) =>
  rpc(u.db, "record_inherited", { p_holdings: holdings, p_request_id: requestId });
export const split = (u: User, ticker: string, p_new: number, p_old: number, p_price: string, date = nyDate()) =>
  rpc(u.db, "record_split", { p_ticker: ticker, p_new, p_old, p_price, p_date: date, p_request_id: randomUUID() });
/** 가장 최근에 입력한 현재가를 취소한다. */
export const voidPrices = async (u: User, batch?: string) =>
  rpc(u.db, "void_prices", { p_batch: batch ?? (await status(u)).price_entries[0].batch_id, p_reason: "오타" });
export const correct = (u: User, p_id: string, p_amount: string) =>
  rpc(u.db, "correct_cash_flow", { p_id, p_amount, p_reason: "금액 오타" });

// 성장 ----------------------------------------------------------------------

/** 창업일을 정해 두면 달력을 마음대로 고를 수 있다. */
export const foundedAt = (db: Db, u: User, at: string) => db.admin.query("update companies set founded_at = $2 where user_id = $1", [u.id, at]);
export const setGoals = (u: User, office = "20000", floor = "50000", hq = "100000") =>
  rpc(u.db, "set_building_goals", { p_goals: { office, floor, hq } });
/** 앱의 기록과 똑같은 증권사 잔고 */
export const broker = async (u: User) => {
  const s = await status(u);
  return { cash: s.cash, holdings: s.positions.map((p: any) => ({ ticker: p.ticker, quantity: p.quantity })) };
};
/** 정한 시각(now)에 결산한다. 현재가는 그날 새로 입력한 것으로 맞춘다. */
export async function closeMonth(db: Db, u: User, month: string, now: string, over: Record<string, unknown> = {}, fresh = true) {
  if (fresh) await db.admin.query("update prices set price_date = ($2::timestamptz at time zone 'America/New_York')::date where user_id = $1", [u.id, now]);
  return rpc(db.admin, "_close_month", { p_user: u.id, p_month: month, p_input: { ...(await broker(u)), note: "차분한 한 달", ...over }, p_now: now });
}
export const reviewTrade = (u: User, id: number, over = {}) =>
  rpc(u.db, "save_trade_review", { p_trade_id: id, p_review: { premise: "partly", followed_plan: true, tag: "sold_early", lesson: "조건을 더 구체적으로 적는다", ...over } });
export const followUp = (u: User, id: number, p_prevention = "앱을 열기 전에 결재서부터 쓴다") =>
  rpc(u.db, "save_accident_followup", { p_trade_id: id, p_prevention });
export const points = (c: any) => [c.points_close, c.points_review, c.points_accident];
