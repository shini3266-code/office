// 화면 시각은 한국, 체결일은 뉴욕 기준이다.
const ymd = (zone: string, now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);

export const seoulDate = (now = new Date()) => ymd("Asia/Seoul", now);
export const newYorkDate = (now = new Date()) => ymd("America/New_York", now);

export const seoulTime = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(iso));

export const seoulDay = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric" }).format(new Date(iso));

export function isRuleWindow(now = new Date()): boolean {
  const [, month, day] = seoulDate(now).split("-").map(Number);
  return month % 3 === 1 && day <= 7;
}

export function nextRuleWindow(now = new Date()): string {
  const [year, month] = seoulDate(now).split("-").map(Number);
  const next = month + 3 - ((month - 1) % 3);
  return next > 12 ? `${year + 1}년 1월 1일` : `${year}년 ${next}월 1일`;
}

export function remaining(until: string, now: Date): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(until) - now.getTime()) / 60_000));
  const h = Math.floor(minutes / 60);
  return h ? `${h}시간 ${minutes % 60}분` : `${minutes}분`;
}
