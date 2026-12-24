import type { BuyMemo, CompanyStatus, Draft, Proposal, Side } from "../../data/types";
import { clean } from "../../data/format";

export type DisplayState = "작성 중" | "숙성 중" | "승인 가능" | "승인됨" | "만료" | "체결 완료" | "반려" | "철회";

export function displayState(p: Proposal, now: Date): DisplayState {
  switch (p.status) {
    case "draft": return "작성 중";
    case "submitted": return now.getTime() >= Date.parse(p.ready_at!) ? "승인 가능" : "숙성 중";
    case "approved": return now.getTime() < Date.parse(p.expires_at!) ? "승인됨" : "만료";
    case "filled": return "체결 완료";
    case "rejected": return "반려";
    case "withdrawn": return "철회";
  }
}

const ORDER: DisplayState[] = ["승인 가능", "승인됨", "숙성 중", "작성 중", "만료", "체결 완료", "반려", "철회"];
export const byUrgency = (now: Date) => (a: Proposal, b: Proposal) =>
  ORDER.indexOf(displayState(a, now)) - ORDER.indexOf(displayState(b, now)) || b.updated_at.localeCompare(a.updated_at);

export function emptyDraft(side: Side): Draft {
  if (side === "sell") return { side, ticker: "", company_name: "", quantity: "", exit_condition_id: "", memo: { reason: "" } };
  return {
    side, ticker: "", company_name: "", amount_usd: "", max_price_usd: "",
    memo: {
      reasons: ["", "", ""], why_now: "", why_price: "", why_size: "",
      bear_cases: [1, 2, 3].map(() => ({ risk: "", answer: "" })), exit_conditions: [{ id: "c1", text: "" }],
      worst_loss_usd: "", worst_impact: "", no_debt: false, understand: false,
    },
  };
}

/** 서버에 보내기 전에 숫자의 쉼표와 티커의 대소문자, 빈 조건을 정리한다. */
export function normalize(d: Draft): Draft {
  const n = (v?: string) => (v === undefined ? undefined : clean(v));
  const memo = { ...d.memo };
  if (memo.worst_loss_usd !== undefined) memo.worst_loss_usd = clean(memo.worst_loss_usd);
  if (memo.exit_conditions) memo.exit_conditions = memo.exit_conditions.filter((c) => c.text.trim());
  return {
    ...d, ticker: d.ticker.trim().toUpperCase(), company_name: d.company_name.trim(),
    amount_usd: n(d.amount_usd), max_price_usd: n(d.max_price_usd), quantity: n(d.quantity), memo,
  };
}

/** 이 기기에 남은 글이 서버의 글보다 먼저 쓰인 것이고 내용도 다르면 어느 쪽을 쓸지 물어야 한다. */
export function conflicts(local: { draft: Draft; base: string | null }, server: Proposal): boolean {
  if (local.base && Date.parse(server.updated_at) <= Date.parse(local.base)) return false;
  const text = (v: unknown): string => (Array.isArray(v) ? `[${v.map(text)}]` : v && typeof v === "object"
    ? `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${k}:${text(x)}`)}}` : JSON.stringify(v));
  return text(normalize(local.draft)) !== text(normalize(server.draft));
}

const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";
const bears = (m: Partial<BuyMemo>) => (m.bear_cases ?? []).filter((b) => filled(b.risk) && filled(b.answer)).length;
const reasons = (m: Partial<BuyMemo>) => (m.reasons ?? []).filter(filled).length;

/** 빈칸. 서버의 _missing()과 같은 기준이며, 최종 판정은 서버가 한다. */
export function missingFields(d: Draft): string[] {
  const m = d.memo;
  const checks: [string, boolean][] = d.side === "sell"
    ? [["ticker", filled(d.ticker)], ["company_name", filled(d.company_name)], ["quantity", filled(d.quantity)], ["reason", filled(m.reason)]]
    : [
      ["ticker", filled(d.ticker)], ["company_name", filled(d.company_name)],
      ["amount_usd", filled(d.amount_usd)], ["max_price_usd", filled(d.max_price_usd)], ["reasons", reasons(m) === 3],
      ["why_now", filled(m.why_now)], ["why_price", filled(m.why_price)], ["why_size", filled(m.why_size)],
      ["bear_cases", bears(m) === 3], ["exit_conditions", (m.exit_conditions ?? []).some((c) => filled(c.text))],
      ["worst_loss_usd", filled(m.worst_loss_usd)], ["worst_impact", filled(m.worst_impact)],
      ["no_debt", m.no_debt === true], ["understand", m.understand === true],
    ];
  return checks.filter(([, ok]) => !ok).map(([k]) => k);
}

export type Finding = { officer: string; field: string; text: string };

export function review(d: Draft): Finding[] {
  const say: Record<string, [string, string]> = {
    ticker: ["애널리스트", "어떤 종목인지 티커가 없습니다."],
    company_name: ["애널리스트", "회사 이름이 없습니다."],
    reasons: ["애널리스트", `사는 이유가 ${3 - reasons(d.memo)}문장 더 필요합니다. 못 쓰면 탈락입니다.`],
    bear_cases: ["반대 심사역", `망할 이유와 답변이 ${3 - bears(d.memo)}개 더 필요합니다.`],
    why_now: ["투자위원장", "왜 지금인지 답해 주세요."],
    why_price: ["투자위원장", "왜 이 가격인지 답해 주세요."],
    why_size: ["투자위원장", "왜 이 비중인지 답해 주세요."],
    reason: ["투자위원장", "파는 이유와 근거를 적어 주세요."],
    amount_usd: ["리스크 관리자", "얼마를 쓸지 정해지지 않았습니다."],
    max_price_usd: ["리스크 관리자", "얼마까지 치를지 최고 단가가 없습니다."],
    quantity: ["리스크 관리자", "몇 주를 팔지 정해지지 않았습니다."],
    exit_conditions: ["리스크 관리자", "틀렸다고 인정할 조건이 하나는 있어야 합니다."],
    worst_loss_usd: ["리스크 관리자", "최악의 경우 얼마를 잃는지 적어 주세요."],
    worst_impact: ["리스크 관리자", "그 손실이 회사에 어떤 타격인지 적어 주세요."],
    no_debt: ["리스크 관리자", "빌린 돈이 아닌지 확인해 주세요."],
    understand: ["리스크 관리자", "이해하는 사업인지 확인해 주세요."],
  };
  return missingFields(d).map((field) => ({ field, officer: say[field][0], text: say[field][1] }));
}

/** 화면에 미리 보여줄 대략의 비중. 판정은 서버가 정확한 값으로 한다. */
export function previewWeight(d: Draft, s: CompanyStatus): string | null {
  const amount = Number(clean(d.amount_usd ?? ""));
  const equity = Number(s.equity);
  if (!(amount > 0) || !(equity > 0)) return null;
  const held = Number(s.positions.find((p) => p.ticker === d.ticker.trim().toUpperCase())?.value ?? 0);
  return (((held + amount) * 100) / equity).toFixed(2);
}
