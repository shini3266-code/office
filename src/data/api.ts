import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AccidentCode, AccidentFollowup, AiReviewRow, AnalystStatus, Backup, BoardMeeting, CashFlow, CashFlowInput, ClosingInput, CompanyData, CompanyStatus, Draft, DrawdownReview,
  Garden, Goals, GrowthStatus, HoldingInput, HoldingMemo, Letter, MonthClosing, Promotion, Proposal, ResearchRequest, ReviewerStatus, RoomId, RuleInput, RuleSet, Trade, TradeInput,
  TradeReview, TradeReviewInput,
} from "./types";

/** 읽을 칸과 정렬 기준. numeric은 정확도를 지키려고 문자열로 받는다. */
export const TABLES = {
  companies: { key: "user_id", columns: "user_id,name,founded_at,peak_from_id" },
  rule_sets: { key: "id", columns: "id,user_id,version,max_position_pct::text,maturation_hours,drawdown_pct::text,approval_valid_days,price_valid_days,effective_at" },
  proposals: { key: "id", columns: "id,user_id,side,status,draft,ticker,company_name,amount_usd::text,max_price_usd::text,quantity::text,memo,exit_condition_id,rule_version,submitted_at,ready_at,approved_at,expires_at,approval_answer,created_at,updated_at" },
  proposal_events: { key: "id", columns: "id,proposal_id,user_id,kind,note,created_at" },
  holding_memos: { key: "ticker", columns: "user_id,ticker,memo,updated_at" },
  trades: { key: "id", columns: "id,user_id,proposal_id,kind,ticker,trade_date,quantity::text,price::text,fee::text,tax::text,fx_rate::text,units_delta::text,accident_codes,accident_note,request_id,created_at,canceled_at,cancel_reason" },
  cash_flows: { key: "id", columns: "id,user_id,kind,usd_amount::text,krw_amount::text,fx_rate::text,fee_usd::text,occurred_on,units_delta::text,corrections,request_id,created_at,canceled_at,cancel_reason" },
  prices: { key: "id", columns: "id,user_id,ticker,price::text,price_date,batch_id,created_at,voided_at,void_reason" },
  fx_rates: { key: "id", columns: "id,user_id,krw_per_usd::text,rate_date,created_at" },
  nav_points: { key: "id", columns: "id,user_id,equity::text,units::text,nav::text,cause,batch_id,cash_flow_id,trade_id,price_id,created_at,voided_at" },
  drawdown_reviews: { key: "id", columns: "id,user_id,body,nav::text,peak::text,created_at" },
  growth: { key: "user_id", columns: "user_id,goal_office::text,goal_floor::text,goal_hq::text,building,garden,created_at" },
  trade_reviews: { key: "trade_id", columns: "trade_id,user_id,premise,followed_plan,tag,lesson,created_at" },
  accident_followups: { key: "trade_id", columns: "trade_id,user_id,prevention,created_at" },
  promotions: { key: "id", columns: "id,user_id,source,source_key,room_id,earned_at,opened_at" },
  month_closings: { key: "id", columns: "id,user_id,month,points_close,points_review,points_accident,equity::text,cash::text,net_deposits::text,nav::text,building,broker,mismatch_note,note,last_trade_id,closed_at" },
  board_meetings: { key: "id", columns: "id,user_id,quarter,points,passed,max_drawdown_pct::text,held_at" },
  letters: { key: "id", columns: "id,user_id,quarter,body,written_at,opens_at" },
  ai_reviews: { key: "id", columns: "id,user_id,proposal_id,submitted_at,snapshot,points,created_at" },
  research_requests: { key: "id", columns: "id,user_id,ticker,company_name,question,created_at,canceled_at,report,reported_at" },
} as const;

const PAGE = 1000;

export interface Api {
  isSignedIn(): Promise<boolean>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** 로그인이 풀리면 부른다. 돌려준 함수로 구독을 끊는다. */
  onSignedOut(callback: () => void): () => void;

  load(): Promise<CompanyData | null>;
  exportAll(): Promise<Backup>;
  companyStatus(): Promise<CompanyStatus>;

  foundCompany(name: string, rules: RuleInput): Promise<void>;
  amendRules(rules: RuleInput): Promise<void>;
  recordCashFlow(flow: CashFlowInput, requestId: string): Promise<void>;
  cancelCashFlow(id: number, reason: string): Promise<void>;
  recordPrices(prices: { ticker: string; price: string }[], date: string, requestId: string): Promise<void>;
  /** 이미 쓴 돈의 입금은 취소할 수 없어서 금액만 고친다. */
  correctCashFlow(id: number, amount: string, reason: string): Promise<void>;
  voidPrices(batchId: string, reason: string): Promise<void>;
  recordFxRate(rate: string, date: string): Promise<void>;
  fileDrawdownReview(body: string): Promise<void>;
  /** 저장한 시각을 돌려준다. */
  saveDraft(id: string, draft: Draft): Promise<string>;
  submitProposal(id: string): Promise<void>;
  reviseProposal(id: string): Promise<void>;
  approveProposal(id: string, answer: string): Promise<void>;
  closeProposal(id: string, action: "reject" | "withdraw" | "filled", note: string): Promise<void>;
  saveHoldingMemo(ticker: string, memo: HoldingMemo): Promise<void>;
  recordTrade(trade: TradeInput, requestId: string): Promise<{ accident_codes: AccidentCode[] }>;
  recordInherited(holdings: HoldingInput[], requestId: string): Promise<void>;
  recordSplit(s: { ticker: string; newShares: number; oldShares: number; price: string; date: string }, requestId: string): Promise<void>;
  cancelTrade(id: number, reason: string): Promise<void>;

  growthStatus(): Promise<GrowthStatus>;
  setBuildingGoals(goals: Goals): Promise<void>;
  saveTradeReview(tradeId: number, review: TradeReviewInput): Promise<void>;
  saveAccidentFollowup(tradeId: number, prevention: string): Promise<void>;
  /** 이미 결산한 달이면 저장된 결산을 돌려준다. */
  closeMonth(month: string, input: ClosingInput): Promise<Pick<MonthClosing, "month" | "points_close" | "points_review" | "points_accident" | "building">>;
  holdBoard(quarter: string): Promise<Pick<BoardMeeting, "quarter" | "points" | "passed">>;
  openRoom(promotionId: number, room: RoomId): Promise<void>;
  writeLetter(body: string): Promise<void>;
  saveGarden(garden: Garden): Promise<void>;

  reviewerStatus(): Promise<ReviewerStatus>;
  /** 새 출입증. 이때만 볼 수 있고, 예전 것은 바로 막힌다. */
  issueReviewerPass(): Promise<string>;
  revokeReviewerPass(): Promise<void>;

  analystStatus(): Promise<AnalystStatus>;
  /** 같은 번호로 다시 보내도 의뢰는 하나다. */
  requestResearch(id: string, ticker: string, companyName: string, question: string): Promise<void>;
  cancelResearch(id: string): Promise<void>;
}

export function createSupabaseApi(client: SupabaseClient): Api {
  const call = async (name: string, args?: object): Promise<any> => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  };

  const readAll = async (table: keyof typeof TABLES): Promise<unknown[]> => {
    const rows: unknown[] = [];
    const { key, columns }: { key: string; columns: string } = TABLES[table];
    for (;;) {
      const { data, error } = await client.from(table).select(columns)
        .order(key).range(rows.length, rows.length + PAGE - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE) return rows;
    }
  };

  return {
    async isSignedIn() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session !== null;
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
    },
    onSignedOut(callback) {
      const { data } = client.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") callback(); });
      return () => data.subscription.unsubscribe();
    },

    async load() {
      const [company] = (await readAll("companies")) as CompanyData["company"][];
      if (!company) return null;
      const [
        rules, status, proposals, trades, cashFlows, reviews, growthStatus, closings, tradeReviews, followups, promotions, boards, letters,
        reviewerStatus, aiReviews, analystStatus, research,
      ] = await Promise.all([
        readAll("rule_sets"), this.companyStatus(), readAll("proposals"), readAll("trades"), readAll("cash_flows"), readAll("drawdown_reviews"),
        this.growthStatus(), readAll("month_closings"), readAll("trade_reviews"), readAll("accident_followups"), readAll("promotions"), readAll("board_meetings"),
        readAll("letters"), this.reviewerStatus(), readAll("ai_reviews"), this.analystStatus(), readAll("research_requests"),
      ]);
      return {
        company, status,
        rules: (rules as RuleSet[]).sort((a, b) => b.version - a.version),
        proposals: (proposals as Proposal[]).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
        trades: (trades as Trade[]).sort((a, b) => b.trade_date.localeCompare(a.trade_date) || b.id - a.id),
        cashFlows: (cashFlows as CashFlow[]).sort((a, b) => b.id - a.id),
        reviews: (reviews as DrawdownReview[]).sort((a, b) => b.id - a.id),
        growth: {
          status: growthStatus,
          closings: (closings as MonthClosing[]).sort((a, b) => b.month.localeCompare(a.month)),
          tradeReviews: tradeReviews as TradeReview[],
          followups: followups as AccidentFollowup[],
          promotions: promotions as Promotion[],
          boards: (boards as BoardMeeting[]).sort((a, b) => b.id - a.id),
          letters: (letters as Letter[]).sort((a, b) => b.id - a.id),
        },
        reviewer: { status: reviewerStatus, reviews: (aiReviews as AiReviewRow[]).sort((a, b) => b.id - a.id) },
        research: { status: analystStatus, requests: (research as ResearchRequest[]).sort((a, b) => b.created_at.localeCompare(a.created_at)) },
      };
    },
    async exportAll() {
      const tables: Backup["tables"] = {};
      for (const t of Object.keys(TABLES) as (keyof typeof TABLES)[]) tables[t] = await readAll(t);
      return { format: 1, exported_at: new Date().toISOString(), tables };
    },
    companyStatus: () => call("company_status"),

    foundCompany: (p_name, p_rules) => call("found_company", { p_name, p_rules }),
    amendRules: (p_rules) => call("amend_rules", { p_rules }),
    recordCashFlow: (p_flow, p_request_id) => call("record_cash_flow", { p_flow, p_request_id }),
    cancelCashFlow: (p_id, p_reason) => call("cancel_cash_flow", { p_id, p_reason }),
    recordPrices: (p_prices, p_price_date, p_request_id) => call("record_prices", { p_prices, p_price_date, p_request_id }),
    correctCashFlow: (p_id, p_amount, p_reason) => call("correct_cash_flow", { p_id, p_amount, p_reason }),
    voidPrices: (p_batch, p_reason) => call("void_prices", { p_batch, p_reason }),
    recordFxRate: (p_rate, p_date) => call("record_fx_rate", { p_rate, p_date }),
    fileDrawdownReview: (p_body) => call("file_drawdown_review", { p_body }),
    saveDraft: (p_id, p_draft) => call("save_draft", { p_id, p_draft }),
    submitProposal: (p_id) => call("submit_proposal", { p_id }),
    reviseProposal: (p_id) => call("revise_proposal", { p_id }),
    approveProposal: (p_id, p_answer) => call("approve_proposal", { p_id, p_answer }),
    closeProposal: (p_id, p_action, p_note) => call("close_proposal", { p_id, p_action, p_note }),
    saveHoldingMemo: (p_ticker, p_memo) => call("save_holding_memo", { p_ticker, p_memo }),
    recordTrade: (p_trade, p_request_id) => call("record_trade", { p_trade, p_request_id }),
    recordInherited: (p_holdings, p_request_id) => call("record_inherited", { p_holdings, p_request_id }),
    recordSplit: (s, p_request_id) => call("record_split", {
      p_ticker: s.ticker, p_new: s.newShares, p_old: s.oldShares, p_price: s.price, p_date: s.date, p_request_id }),
    cancelTrade: (p_id, p_reason) => call("cancel_trade", { p_id, p_reason }),

    growthStatus: () => call("growth_status"),
    setBuildingGoals: (p_goals) => call("set_building_goals", { p_goals }),
    saveTradeReview: (p_trade_id, p_review) => call("save_trade_review", { p_trade_id, p_review }),
    saveAccidentFollowup: (p_trade_id, p_prevention) => call("save_accident_followup", { p_trade_id, p_prevention }),
    closeMonth: (p_month, p_input) => call("close_month", { p_month, p_input }),
    holdBoard: (p_quarter) => call("hold_board", { p_quarter }),
    openRoom: (p_promotion_id, p_room) => call("open_room", { p_promotion_id, p_room }),
    writeLetter: (p_body) => call("write_letter", { p_body }),
    saveGarden: (p_garden) => call("save_garden", { p_garden }),

    reviewerStatus: () => call("reviewer_status"),
    issueReviewerPass: () => call("issue_reviewer_pass"),
    revokeReviewerPass: () => call("revoke_reviewer_pass"),

    analystStatus: () => call("analyst_status"),
    requestResearch: (p_id, p_ticker, p_company_name, p_question) => call("request_research", { p_id, p_ticker, p_company_name, p_question }),
    cancelResearch: (p_id) => call("cancel_research", { p_id }),
  };
}
