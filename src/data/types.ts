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

export type Goals = { office: string; floor: string; hq: string };
/** 새로 여는 방. 사무실 배치의 부서 id를 그대로 쓴다. */
export type RoomId = "brand" | "strategy2" | "reels" | "carousel" | "partner";
export type Cat = "none" | "cheese" | "black" | "calico";
export type Decor = "tree" | "bench" | "light" | "pond";
export type Garden = { cat: Cat; decor: Decor[] };
export type GrowthStatus = {
  goals: Goals | null; suggested_goals: Goals | null; can_change_goals: boolean;
  /** 0 원룸, 1 사무실, 2 한 층, 3 사옥 */
  building: number;
  garden: Garden; equity: string; net_deposits: string;
  /** 지금 결산할 수 있는 달의 1일 */
  closable_month: string | null;
  to_review: number[]; to_follow_up: number[]; board_quarter: string | null;
  rank: number; open_promotion_id: number | null; rooms: RoomId[];
};
export type MonthClosing = {
  id: number; month: string; points_close: number; points_review: number; points_accident: number;
  equity: string; cash: string; net_deposits: string; nav: string; building: number;
  mismatch_note: string | null; note: string; closed_at: string;
};
export type ClosingInput = { cash: string; holdings: { ticker: string; quantity: string }[]; mismatch_note?: string; note: string };
export type LessonTag = "weak_reason" | "sold_early" | "sold_late" | "too_big" | "reacted_to_news" | "as_planned";
export type TradeReviewInput = { premise: "yes" | "partly" | "no"; followed_plan: boolean; tag: LessonTag; lesson: string };
export type TradeReview = TradeReviewInput & { trade_id: number; created_at: string };
export type AccidentFollowup = { trade_id: number; prevention: string; created_at: string };
export type Promotion = { id: number; source: "first_closing" | "board"; room_id: RoomId | null; earned_at: string; opened_at: string | null };
export type BoardMeeting = { id: number; quarter: string; points: number; passed: boolean; max_drawdown_pct: string; held_at: string };
export type Letter = { id: number; quarter: string; body: string; written_at: string; opens_at: string };

/** opened: 원문을 직접 열어 봤는지 */
export type Source = { title: string; url: string; opened: boolean };
export type ReviewField = "reasons" | "why_now" | "why_price" | "why_size" | "bear_cases" | "exit_conditions" | "worst_case" | "overall";
export type ReviewPoint = { field: ReviewField; claim: string; detail: string; sources: Source[] };
export type AiReviewRow = {
  id: number; proposal_id: string; submitted_at: string; points: ReviewPoint[]; created_at: string;
  /** 심사역이 읽은 글 */
  snapshot: { ticker: string; company_name: string; max_price_usd: string; memo: BuyMemo };
};
export type ReviewerStatus = { has_pass: boolean; issued_at: string | null; last_seen_at: string | null; used: number; month_limit: number };

export type ResearchFact = { text: string; sources: Source[] };
export type ResearchReport = {
  business: ResearchFact[];
  numbers: { label: string; period: string; value: string; sources: Source[] }[];
  events: (ResearchFact & { date: string })[];
  risks: ResearchFact[];
  answer: ResearchFact[];
  missing: string[];
};
export type ResearchRequest = {
  id: string; ticker: string; company_name: string; question: string; created_at: string; canceled_at: string | null;
  report: ResearchReport | null; reported_at: string | null;
};
export type AnalystStatus = { last_seen_at: string | null; used: number; month_limit: number; remaining_today: number };

export type CompanyData = {
  company: { name: string; founded_at: string };
  rules: RuleSet[];
  status: CompanyStatus;
  proposals: Proposal[];
  trades: Trade[];
  cashFlows: CashFlow[];
  reviews: DrawdownReview[];
  growth: {
    status: GrowthStatus; closings: MonthClosing[]; tradeReviews: TradeReview[]; followups: AccidentFollowup[];
    promotions: Promotion[]; boards: BoardMeeting[]; letters: Letter[];
  };
  /** 반론은 최근 것부터 */
  reviewer: { status: ReviewerStatus; reviews: AiReviewRow[] };
  /** 최근 의뢰부터 */
  research: { status: AnalystStatus; requests: ResearchRequest[] };
};
export type Backup = { format: 1; exported_at: string; tables: Record<string, unknown[]> };
