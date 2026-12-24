// 문자열 숫자를 그대로 표시한다. (JS 숫자로 바꾸면 큰 값에서 반올림된다)
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+$)/g, ",");

export function num(value: string): string {
  const [, sign, int, frac] = /^(-?)(\d+)(\.\d+)?$/.exec(value) ?? [];
  return int === undefined ? value : `${sign}${group(int)}${frac ?? ""}`;
}

export function usd(value: string | null | undefined): string {
  if (!value) return "—";
  const text = num(value);
  return text.startsWith("-") ? `-$${text.slice(1)}` : `$${text}`;
}

export const krw = (value: string | null | undefined) => (value ? `${num(value)}원` : "—");

/** "$1,234.5 " → "1234.5". 숫자가 아닌 글자는 서버가 거절하도록 남겨 둔다. */
export const clean = (value: string) => value.replace(/[\s,$₩]/g, "");

/** 최고점에서 줄어든 비율 */
export const drawdown = (pct: string): string => (Number(pct) > 0 ? `-${pct}%` : "0%");
