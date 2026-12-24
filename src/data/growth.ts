// 성장 기록의 이름과 표시용 계산. 점수, 승급, 승진은 서버가 판정한다.
import { DEPARTMENTS, UNLOCKABLE } from "../../company.config";
import type { Cat, CompanyData, Decor, GrowthStatus, LessonTag, MonthClosing, RoomId, TradeReview } from "./types";

export const RANKS = ["수습 대표", "대표", "책임 대표", "수석 대표", "총괄 대표", "회장"];
export const BUILDINGS = ["원룸", "사무실", "한 층", "사옥"];
export const LESSONS: Record<LessonTag, string> = {
  weak_reason: "산 이유가 약했다",
  sold_early: "너무 일찍 팔았다",
  sold_late: "너무 늦게 팔았다",
  too_big: "비중이 컸다",
  reacted_to_news: "뉴스나 분위기에 휩쓸렸다",
  as_planned: "계획대로 했다",
};
export const CATS: Record<Cat, string> = { none: "없음", cheese: "치즈", black: "까망", calico: "삼색" };
export const DECOR: Record<Decor, string> = { tree: "나무", bench: "벤치", light: "전구", pond: "연못" };
export const ROOM_IDS = UNLOCKABLE as RoomId[];
export const roomInfo = (id: RoomId) => DEPARTMENTS.find((d) => d.id === id)!;
export const TO_BUILDING = ["원룸으로", "사무실로", "한 층으로", "사옥으로"];
export const toRank = (rank: number) => `${RANKS[rank]}${rank === 5 ? "으로" : "로"}`;
const OPENED: Record<RoomId, string> = {
  brand: "기록 보관실을", strategy2: "교육실을", reels: "역사관을", carousel: "서한실을", partner: "옥상 정원을",
};

export function goalProgress(s: GrowthStatus): { next: string | null; goal: string | null; pct: number } {
  if (s.building >= 3) return { next: null, goal: null, pct: 100 };
  const goal = s.goals ? [s.goals.office, s.goals.floor, s.goals.hq][s.building] : null;
  const pct = goal ? Math.min(100, Math.max(0, Math.floor((Number(s.equity) * 100) / Number(goal)))) : 0;
  return { next: BUILDINGS[s.building + 1], goal, pct };
}

const cents = (v: string) => {
  const [, sign, int, frac = ""] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(v) ?? ["", "", "0"];
  return BigInt(`${sign}${int}${frac.padEnd(2, "0").slice(0, 2)}`);
};
/** 순자산에서 넣은 돈을 뺀, 운용으로 늘거나 준 돈 */
export function operations(equity: string, netDeposits: string): string {
  const diff = cents(equity) - cents(netDeposits);
  const digits = String(diff < 0n ? -diff : diff).padStart(3, "0");
  return `${diff < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function lessonRanking(reviews: TradeReview[]): { tag: LessonTag; count: number }[] {
  return (Object.keys(LESSONS) as LessonTag[])
    .map((tag) => ({ tag, count: reviews.filter((r) => r.tag === tag).length }))
    .filter((x) => x.count)
    .sort((a, b) => Number(a.tag === "as_planned") - Number(b.tag === "as_planned") || b.count - a.count);
}

export function timeline({ company, growth }: CompanyData): { at: string; icon: string; text: string }[] {
  const oldest = [...growth.closings].reverse();
  const byTime = [...growth.promotions].sort((a, b) => Date.parse(a.earned_at) - Date.parse(b.earned_at));
  return [
    { at: company.founded_at, icon: "🌱", text: `${company.name} 창업` },
    ...oldest.filter((c, i) => c.building > (oldest[i - 1]?.building ?? 0)).map((c) => ({ at: c.closed_at, icon: "🏢", text: `${TO_BUILDING[c.building]} 이사` })),
    ...byTime.map((p, i) => ({ at: p.earned_at, icon: "🎖️", text: `${toRank(i + 1)} 승진` })),
    ...byTime.flatMap((p) => (p.room_id && p.opened_at ? [{ at: p.opened_at, icon: "🔑", text: `${OPENED[p.room_id]} 열었습니다` }] : [])),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export const quarterMonths = (quarter: string): string[] => {
  const [year, month] = quarter.split("-").map(Number);
  return [0, 1, 2].map((i) => `${year}-${String(month + i).padStart(2, "0")}-01`);
};
export const quarterName = (quarter: string) => `${quarter.slice(0, 4)}년 ${(Number(quarter.slice(5, 7)) + 2) / 3}분기`;
export const monthName = (month: string) => `${Number(month.slice(5, 7))}월`;
export const quarterOf = (month: string) => `${month.slice(0, 4)}-${String(Math.floor((Number(month.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
export const closingPoints = (c: Pick<MonthClosing, "points_close" | "points_review" | "points_accident">) => c.points_close + c.points_review + c.points_accident;
