import type { CompanyData, ResearchReport, ResearchRequest } from "../../data/types";

export type Reported = ResearchRequest & { report: ResearchReport; reported_at: string };

const DAILY = 2;
const DAY = 86_400_000;

export const sameTicker = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** 먼저 맡긴 것부터 */
export const waiting = (data: CompanyData) =>
  data.research.requests.filter((r) => !r.report && !r.canceled_at).sort((a, b) => a.created_at.localeCompare(b.created_at));

/** 최근에 온 자료부터 */
export const reported = (data: CompanyData) =>
  data.research.requests.filter((r): r is Reported => !!r.report).sort((a, b) => b.reported_at.localeCompare(a.reported_at));

export const isOld = (r: Reported, now: Date) => now.getTime() - Date.parse(r.reported_at) > 30 * DAY;

/** 애널리스트는 매일 서울 19시 38분에 다녀간다. */
const visitedToday = (now: Date) => (now.getTime() + 9 * 3_600_000) % DAY >= (19 * 60 + 38) * 60_000;

/** order: 기다리는 순서(0부터). 출입증이 있을 때만 쓴다. */
export function waitText({ status }: CompanyData["research"], order: number, now: Date): string {
  const month = status.month_limit - status.used;
  if (month < 1) return "다음 달에 조사합니다";
  const tomorrow = visitedToday(now);
  if (order >= Math.min(month, tomorrow ? DAILY : status.remaining_today)) return "차례를 기다립니다";
  return tomorrow ? "내일 저녁에 조사합니다" : "오늘 저녁에 조사합니다";
}
