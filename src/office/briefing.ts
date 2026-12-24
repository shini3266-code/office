// 실제 기록을 직원의 말로 바꾼다. 여기 없는 말은 직원이 하지 않는다.
import { DEPARTMENTS, VACANT_DEPTS } from "../../company.config";
import { accidentText } from "../data/accidents";
import { num, usd } from "../data/format";
import type { CompanyData, Proposal } from "../data/types";
import type { OfficeEvent } from "../game/sim";
import { displayState, missingFields, type DisplayState } from "../pages/approvals/state";

export type Light = "할 일" | "평온" | "공실";
const DAY = 86_400_000;

const pick = (data: CompanyData, now: Date, state: DisplayState) => data.proposals.filter((p) => displayState(p, now) === state);
const names = (list: Proposal[]) => list.map((p) => `${p.ticker} ${p.side === "buy" ? "매수" : "매도"}`).join(", ");
const accidents = (data: CompanyData) => data.trades.filter((t) => t.accident_codes.length && !t.canceled_at);
const stale = (data: CompanyData) => data.status.positions.filter((p) => p.price_stale).map((p) => p.ticker);
const overLimit = (data: CompanyData) => data.status.positions.filter((p) => p.over_limit).map((p) => p.ticker);
const noMemo = (data: CompanyData) => data.status.positions.filter((p) => !data.status.exit_conditions[p.ticker]?.length).map((p) => p.ticker);

/** 지금 대표에게 알릴 일. 같은 일은 항상 같은 key를 쓴다. */
export function officeEvents(data: CompanyData, now: Date): OfficeEvent[] {
  const { status } = data;
  const events: OfficeEvent[] = pick(data, now, "승인 가능").map((p) => ({
    key: `ready:${p.id}:${p.ready_at}`, deptId: "strategy1", text: `${names([p])} 결재서가 승인 가능합니다. 처음부터 다시 읽어 주세요.` }));
  if (status.buy_blocked)
    events.push({ key: `blocked:${status.peak}`, deptId: "ops", text: `최고점보다 ${status.drawdown_pct}% 줄어 신규 매수를 멈췄습니다. 원인 점검서를 써 주세요.` });
  const old = stale(data);
  if (old.length) events.push({ key: `stale:${old.join()}`, deptId: "finance", text: `${old.join(", ")} 현재가가 오래됐습니다. 새 가격을 입력해 주세요.` });
  for (const t of accidents(data)) {
    if (now.getTime() - Date.parse(t.created_at) > DAY) continue; // 지난 사고를 접속할 때마다 되풀이하지 않는다
    events.push({ key: `accident:${t.id}`, deptId: "review", text: `${t.ticker} 매매를 사고로 기록했습니다. ${accidentText(t.accident_codes)}. 숨기지 않고 적어 주셔서 다행입니다.` });
  }
  return events;
}

export function briefing(data: CompanyData, now: Date): string[] {
  const lines: string[] = [];
  const add = (list: { length: number }, text: string) => { if (list.length) lines.push(text); };
  const [ready, waiting, open, expired] = (["승인 가능", "숙성 중", "승인됨", "만료"] as const).map((s) => pick(data, now, s));
  add(ready, `승인 가능 ${ready.length}건: ${names(ready)}`);
  if (data.status.buy_blocked) lines.push(`최고점 대비 ${data.status.drawdown_pct}% 감소로 신규 매수 중단. 원인 점검서가 필요합니다.`);
  add(open, `승인 후 미체결 ${open.length}건: ${names(open)}`);
  add(expired, `유효 기간이 지난 승인 ${expired.length}건: ${names(expired)}. 정리해 주세요.`);
  add(waiting, `숙성 중 ${waiting.length}건: ${names(waiting)}`);
  add(stale(data), `현재가 갱신 필요: ${stale(data).join(", ")}`);
  add(noMemo(data), `보유 메모가 없는 종목: ${noMemo(data).join(", ")}`);
  add(overLimit(data), `주가 상승으로 한도 초과: ${overLimit(data).join(", ")}. 더 살 수는 없습니다.`);
  return lines.length ? lines : ["오늘 급한 일은 없습니다. 아무것도 사지 않는 것도 결정입니다."];
}

export function deptReport(deptId: string, data: CompanyData, now: Date): string {
  const { status, rules: [rule] } = data;
  const drafts = data.proposals.filter((p) => p.status === "draft" && p.side === "buy");
  const lacking = (field: string) => drafts.filter((p) => missingFields(p.draft).includes(field)).length;
  switch (deptId) {
    case "research":
      return drafts.length ? `작성 중인 매수 결재서 ${drafts.length}건 가운데 ${lacking("reasons")}건은 사는 이유가 덜 채워졌습니다.` : "작성 중인 매수 결재서가 없습니다.";
    case "qa":
      return drafts.length ? `작성 중인 매수 결재서 ${drafts.length}건 가운데 ${lacking("bear_cases")}건은 망할 이유나 답변이 모자랍니다.` : "반론할 매수 결재서가 없습니다.";
    case "strategy1": {
      const [ready, waiting, open] = (["승인 가능", "숙성 중", "승인됨"] as const).map((s) => pick(data, now, s));
      return [`승인 가능 ${ready.length}건`, `숙성 중 ${waiting.length}건`, `승인 후 미체결 ${open.length}건`].join(" · ") + (ready.length ? `. 기다리는 결재서: ${names(ready)}` : "");
    }
    case "ops":
      return `한 종목 한도 ${num(rule.max_position_pct)}%, 숙성 ${rule.maturation_hours}시간, 최고점 대비 ${num(rule.drawdown_pct)}% 줄면 매수 중단입니다. `
        + `지금은 최고점보다 ${status.drawdown_pct}% 아래입니다.${status.buy_blocked ? " 신규 매수를 멈춘 상태입니다." : ""}`;
    case "review": {
      const list = accidents(data);
      return list.length ? `사고 기록은 모두 ${list.length}건입니다. 가장 최근은 ${list[0].trade_date} ${list[0].ticker}: ${accidentText(list[0].accident_codes)}.` : "사고 기록은 없습니다.";
    }
    case "finance":
      return `순자산 ${usd(status.equity)}, 현금 ${usd(status.cash)}, 새로 쓸 수 있는 현금 ${usd(status.available_cash)}입니다.`;
    default:
      return briefing(data, now).join("\n");
  }
}

const TOPICS: [RegExp, string][] = [
  [/사고|감사|위반/, "review"],
  [/결재|승인|숙성|위원/, "strategy1"],
  [/사규|규칙|원칙|한도|리스크|비중/, "ops"],
  [/현금|돈|자본|자산|잔고|재무/, "finance"],
  [/반대|반론|망할/, "qa"],
  [/현황|상황|브리핑|보고|할 일|비서/, "secretary"],
];

export function answer(question: string, data: CompanyData, now: Date): { deptId: string; text: string } {
  const words: string[] = question.toUpperCase().match(/[A-Z][A-Z0-9.-]*/g) ?? [];
  const held = data.status.positions.find((p) => words.includes(p.ticker));
  if (held) return { deptId: "ops", text: `${held.ticker} 비중은 ${held.weight_pct}%입니다. 사규 한도는 ${num(data.rules[0].max_position_pct)}%입니다.` };
  const room = DEPARTMENTS.find((d) => !VACANT_DEPTS.includes(d.id) && question.includes(d.name));
  const deptId = room?.id ?? TOPICS.find(([re]) => re.test(question))?.[1];
  if (deptId) return { deptId, text: deptReport(deptId, data, now) };
  return {
    deptId: "secretary",
    text: "저희는 기록에 있는 것만 답합니다. 종목을 추천하거나 조사하지는 않아요.\n“현황”, “승인 대기”, “현금”, “사규”, “사고 기록”, “AAPL 비중”, “회의 소집”처럼 물어봐 주세요.",
  };
}

export function roomLights(data: CompanyData, now: Date): Record<string, Light> {
  const busy: Record<string, boolean> = {
    strategy1: pick(data, now, "승인 가능").length > 0,
    ops: data.status.buy_blocked,
    finance: stale(data).length > 0,
    secretary: noMemo(data).length > 0 || pick(data, now, "만료").length > 0,
  };
  return Object.fromEntries(DEPARTMENTS.map((d) => [d.id, VACANT_DEPTS.includes(d.id) ? "공실" : busy[d.id] ? "할 일" : "평온"]));
}
