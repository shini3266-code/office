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
