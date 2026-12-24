// 금액, 수량, 비율은 정확도를 지키려고 모두 문자열로 다룬다.

export type Rules = {
  max_position_pct: string;
  maturation_hours: number;
  drawdown_pct: string;
  approval_valid_days: number;
  price_valid_days: number;
};
export type RuleSet = Rules & { id: number; version: number; effective_at: string };
export type RuleInput = Partial<Record<keyof Rules, string>>;

export type ExitCondition = { id: string; text: string };
export type Position = {
  ticker: string; quantity: string; avg_cost: string; price: string; price_date: string; price_stale: boolean;
  value: string; weight_pct: string; over_limit: boolean;
};
export type CompanyStatus = {
  cash: string; available_cash: string; equity: string;
  equity_krw: string | null; fx_rate: string | null; fx_date: string | null;
  nav: string | null; peak: string | null; all_time_peak: string | null;
  drawdown_pct: string; buy_blocked: boolean;
  positions: Position[]; exit_conditions: Record<string, ExitCondition[]>;
  price_entries: { batch_id: string; price_date: string; prices: { ticker: string; price: string }[] }[];
};

export type Side = "buy" | "sell";
export type BuyMemo = {
  reasons: string[]; why_now: string; why_price: string; why_size: string;
  bear_cases: { risk: string; answer: string }[]; exit_conditions: ExitCondition[];
  worst_loss_usd: string; worst_impact: string; no_debt: boolean; understand: boolean;
};
export type Draft = {
  side: Side; ticker: string; company_name: string;
  amount_usd?: string; max_price_usd?: string; quantity?: string; exit_condition_id?: string;
  memo: Partial<BuyMemo> & { reason?: string };
};
export type ProposalStatus = "draft" | "submitted" | "approved" | "filled" | "rejected" | "withdrawn";
export type Proposal = {
  id: string; side: Side; status: ProposalStatus; draft: Draft;
  ticker: string | null; company_name: string | null; amount_usd: string | null; max_price_usd: string | null;
  quantity: string | null; exit_condition_id: string | null; rule_version: number | null;
  submitted_at: string | null; ready_at: string | null; approved_at: string | null; expires_at: string | null;
  approval_answer: string | null; created_at: string; updated_at: string;
};

export type AccidentCode = "no_approval" | "before_approval" | "expired" | "over_amount" | "over_price";
export type Trade = {
  id: number; proposal_id: string | null; kind: "buy" | "sell" | "inherited" | "split"; ticker: string; trade_date: string;
  quantity: string; price: string; fee: string; tax: string; fx_rate: string | null;
  accident_codes: AccidentCode[]; accident_note: string | null; request_id: string; created_at: string;
  canceled_at: string | null; cancel_reason: string | null;
};
export type TradeInput = {
  kind: Side; proposal_id?: string; ticker: string; trade_date: string; quantity: string; price: string;
  fee: string; tax: string; fx_rate: string; accident_note?: string;
};
export type CashFlow = {
  id: number; kind: "deposit" | "withdrawal" | "dividend"; usd_amount: string; krw_amount: string | null;
  fx_rate: string | null; fee_usd: string | null; occurred_on: string;
  corrections: { usd_amount: string; reason: string; corrected_at: string }[]; request_id: string; created_at: string;
  canceled_at: string | null; cancel_reason: string | null;
};
export type CashFlowInput = {
  kind: CashFlow["kind"]; usd_amount: string; krw_amount?: string; fx_rate?: string; fee_usd?: string; occurred_on: string;
};
export type HoldingInput = { ticker: string; quantity: string; avg_cost: string; price: string };
export type HoldingMemo = { reasons: string[]; exit_conditions: ExitCondition[] };
export type DrawdownReview = { id: number; body: string; nav: string; peak: string; created_at: string };

export type CompanyData = {
  company: { name: string; founded_at: string };
  rules: RuleSet[];
  status: CompanyStatus;
  proposals: Proposal[];
  trades: Trade[];
  cashFlows: CashFlow[];
  reviews: DrawdownReview[];
};
export type Backup = { format: 1; exported_at: string; tables: Record<string, unknown[]> };
