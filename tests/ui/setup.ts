import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { AiReviewRow, BuyMemo, CashFlow, CompanyData, GrowthStatus, MonthClosing, Position, Promotion, Proposal, Trade } from "../../src/data/types";

afterEach(() => { if (typeof window === "undefined") return; cleanup(); localStorage.clear(); sessionStorage.clear(); location.hash = ""; });

/** 필요한 함수만 갈아 끼우는 가짜 서버. 나머지를 부르면 테스트가 실패한다. */
export function stubApi(over: Partial<Api> = {}): Api {
  return new Proxy(over, {
    get: (t, k) => (k in t ? t[k as keyof Api] : k === "then" ? undefined
      : vi.fn(async () => { throw new Error(`예상하지 못한 호출: ${String(k)}`); })),
  }) as Api;
}

export const position = (over: Partial<Position> = {}): Position => ({
  ticker: "AAPL", quantity: "10", avg_cost: "100", price: "100", price_date: "2026-12-23", price_stale: false,
  value: "1000.00", weight_pct: "8.20", over_limit: false, ...over,
});

export function companyData(over: Partial<CompanyData> = {}): CompanyData {
  return {
    company: { name: "나무투자", founded_at: "2026-12-01T00:00:00Z" },
    rules: [{ id: 1, version: 1, effective_at: "2026-12-01T00:00:00Z", max_position_pct: "10", maturation_hours: 24,
      drawdown_pct: "15", approval_valid_days: 7, price_valid_days: 7 }],
    status: { cash: "9000.00", available_cash: "9000.00", equity: "10000.00", equity_krw: null, fx_rate: null, fx_date: null,
      nav: "1000.000000", peak: "1000.000000", all_time_peak: "1000.000000", drawdown_pct: "0.00", buy_blocked: false,
      positions: [], exit_conditions: {}, price_entries: [] },
    proposals: [], trades: [], cashFlows: [], reviews: [], growth: growthData(), reviewer: reviewerData(), ...over,
  };
}

export const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "11111111-1111-4111-8111-111111111111", side: "buy", status: "submitted",
  draft: { side: "buy", ticker: "AAPL", company_name: "애플", amount_usd: "1000", max_price_usd: "200", memo: {
    reasons: ["이유 하나", "이유 둘", "이유 셋"], why_now: "지금", why_price: "가격", why_size: "비중",
    bear_cases: [{ risk: "위험 1", answer: "답 1" }, { risk: "위험 2", answer: "답 2" }, { risk: "위험 3", answer: "답 3" }],
    exit_conditions: [{ id: "c1", text: "매출 감소" }], worst_loss_usd: "500", worst_impact: "5% 감소", no_debt: true, understand: true } },
  ticker: "AAPL", company_name: "애플", amount_usd: "1000", max_price_usd: "200", quantity: null, exit_condition_id: null,
  rule_version: 1, submitted_at: "2026-12-24T00:00:00Z", ready_at: "2026-12-25T00:00:00Z", approved_at: null, expires_at: null,
  approval_answer: null, created_at: "2026-12-24T00:00:00Z", updated_at: "2026-12-24T00:00:00Z", ...over,
});

export const tradeRow = (over: Partial<Trade> = {}): Trade => ({
  id: 1, proposal_id: null, kind: "buy", ticker: "AAPL", trade_date: "2026-12-23", quantity: "1", price: "100", fee: "0", tax: "0",
  fx_rate: "1400", accident_codes: [], accident_note: null, request_id: "r1", created_at: "2026-12-23T00:00:00Z", canceled_at: null, cancel_reason: null, ...over,
});

export const flowRow = (over: Partial<CashFlow> = {}): CashFlow => ({
  id: 1, kind: "deposit", usd_amount: "10000", krw_amount: null, fx_rate: null, fee_usd: null, occurred_on: "2026-12-01",
  corrections: [], request_id: "f1", created_at: "2026-12-01T00:00:00Z", canceled_at: null, cancel_reason: null, ...over,
});

export const growthStatus = (over: Partial<GrowthStatus> = {}): GrowthStatus => ({
  goals: { office: "20000", floor: "50000", hq: "100000" }, suggested_goals: null, can_change_goals: false, building: 0,
  garden: { cat: "none", decor: [] }, equity: "10000.00", net_deposits: "10000.00", closable_month: null, to_review: [], to_follow_up: [],
  board_quarter: null, rank: 0, open_promotion_id: null, rooms: [], ...over,
});
export const growthData = (over: Partial<CompanyData["growth"]> = {}): CompanyData["growth"] => ({
  status: growthStatus(), closings: [], tradeReviews: [], followups: [], promotions: [], boards: [], letters: [], ...over,
});
export const closing = (over: Partial<MonthClosing> = {}): MonthClosing => ({
  id: 1, month: "2026-12-01", points_close: 40, points_review: 30, points_accident: 30, equity: "10000", cash: "10000", net_deposits: "10000",
  nav: "1000", building: 0, mismatch_note: null, note: "차분한 한 달", closed_at: "2027-01-05T00:00:00Z", ...over,
});
export const promotion = (over: Partial<Promotion> = {}): Promotion => ({
  id: 1, source: "first_closing", room_id: null, earned_at: "2027-01-05T00:00:00Z", opened_at: null, ...over,
});

export const reviewerData = (status: Partial<CompanyData["reviewer"]["status"]> = {}, reviews: AiReviewRow[] = []): CompanyData["reviewer"] => ({
  status: { has_pass: true, issued_at: "2026-12-20T00:00:00Z", last_seen_at: "2026-12-24T11:40:00Z", used: 0, month_limit: 10, ...status }, reviews,
});
export const aiReview = (over: Partial<AiReviewRow> = {}): AiReviewRow => ({
  id: 1, proposal_id: proposal().id, submitted_at: proposal().submitted_at!, created_at: "2026-12-24T11:41:00Z",
  snapshot: { ticker: "AAPL", company_name: "애플", max_price_usd: "200", memo: proposal().draft.memo as BuyMemo },
  points: [
    { field: "reasons", claim: "이유 2와 3이 같은 말이다", detail: "둘 다 시장이 커진다는 말이다.", sources: [] },
    { field: "bear_cases", claim: "큰 고객 한 곳의 비중이 빠졌다", detail: "매출의 40%가 한 곳에서 나온다.", sources: [
      { title: "10-K 공시", url: "https://www.sec.gov/a", opened: true }, { title: "어느 기사", url: "https://news.example.com/b", opened: false }] },
    { field: "exit_conditions", claim: "매도 조건에 숫자가 없다", detail: "얼마나 줄면 파는지 정하지 않았다.", sources: [] },
  ], ...over,
});
