import { drawdown } from "../../data/format";
import { monthName, operations, quarterMonths, quarterName, RANKS, roomInfo, ROOM_IDS } from "../../data/growth";
import { isRuleWindow, seoulDate } from "../../data/time";
import type { BoardMeeting, CompanyData } from "../../data/types";
import { QuarterDots, signed } from "../../office/GrowthCard";
import { ErrorNote, useAction, Win } from "../../ui";
import type { PageProps } from "./GrowthPage";

export function RoomPicker({ api, data, refresh, toast, promotionId }: PageProps & { promotionId: number }) {
  const { rank, rooms } = data.growth.status;
  const { busy, error, run } = useAction();
  return (
    <Win title="🔑 새 방 고르기" label="새 방 고르기" className="celebrate">
      <p className="lead">축하합니다. <b>{RANKS[rank]}</b>{rank === 5 ? "으로" : "로"} 승진했습니다. 열고 싶은 방을 하나 골라 주세요.</p>
      <div className="pick-list">
        {ROOM_IDS.filter((id) => !rooms.includes(id)).map((id) => {
          const room = roomInfo(id);
          return (
            <button key={id} disabled={busy} onClick={() => void run(async () => {
              await api.openRoom(promotionId, id);
              toast(`${room.name} 문을 열었습니다`);
              await refresh();
            })}><i aria-hidden="true">{room.icon}</i><b>{room.name}</b><small>{room.task}</small></button>
          );
        })}
      </div>
      <ErrorNote text={error} />
    </Win>
  );
}

/** 이 분기의 결산들이 다룬 기간에 쓴 기록 */
function inQuarter({ company, growth }: CompanyData, quarter: string) {
  const [first, , last] = quarterMonths(quarter);
  const from = growth.closings.find((c) => c.month < first)?.closed_at ?? company.founded_at;
  const to = growth.closings.find((c) => c.month === last)?.closed_at ?? "";
  return <T extends { created_at: string }>(list: T[]) =>
    list.filter((x) => Date.parse(x.created_at) > Date.parse(from) && Date.parse(x.created_at) <= Date.parse(to));
}

function missing({ company, growth }: CompanyData, quarter: string): string[] {
  const founded = `${seoulDate(new Date(company.founded_at)).slice(0, 7)}-01`;
  return quarterMonths(quarter).filter((m) => m >= founded).flatMap((m) => {
    const c = growth.closings.find((x) => x.month === m);
    const name = monthName(m);
    if (!c) return [`${name} 결산 100점`];
    return [...(c.points_review ? [] : [`${name} 복기 30점`]), ...(c.points_accident ? [] : [`${name} 재발 방지책 30점`])];
  });
}

function Report({ data, now, board }: { data: CompanyData; now: Date; board: BoardMeeting }) {
  const { closings, tradeReviews, followups } = data.growth;
  const months = quarterMonths(board.quarter);
  const within = inQuarter(data, board.quarter);
  const last = closings.find((c) => c.month <= months[2]);
  const before = closings.find((c) => c.month < months[0]);
  const gain = last ? operations(operations(last.equity, last.net_deposits), before ? operations(before.equity, before.net_deposits) : "0") : "0.00";
  const lessons = within(tradeReviews).map((r) => r.lesson);
  const preventions = within(followups).map((f) => f.prevention);
  const left = missing(data, board.quarter);
  return (
    <section aria-label={`${quarterName(board.quarter)} 성적표`}>
      <h3 className="form-title">{quarterName(board.quarter)} 성적표</h3>
      <QuarterDots data={data} quarter={board.quarter} now={now} />
      <p className="stamp-total">{board.points}점 / 300점</p>
      <p className="lead">{board.passed ? "240점을 넘어 승진 조건을 채웠습니다." : left.length ? `승진은 240점부터입니다. 다음에 채울 것: ${left.join(", ")}`
        : "창업한 분기라 세 달을 채우지 못했습니다. 다음 분기부터 승진할 수 있습니다."}</p>
      <p className="note">최대 하락 {drawdown(board.max_drawdown_pct)} · 운용 {signed(gain)} (참고용, 승진과 관계없음)</p>
      {lessons.length ? <><h4>이번 분기의 교훈</h4><ul className="brief-list">{lessons.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
      {preventions.length ? <><h4>재발 방지책</h4><ul className="brief-list">{preventions.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
    </section>
  );
}

export default function Board({ api, data, refresh, toast, now }: PageProps) {
  const { status, boards } = data.growth;
  const { busy, error, run } = useAction();
  const quarter = status.board_quarter;
  if (!quarter && !boards.length) return null;
  return (
    <Win title="🏛️ 이사회">
      {quarter ? (
        <>
          <p className="lead">{quarterName(quarter)}를 돌아볼 시간입니다. 세 달 점수가 240점 이상이면 승진하고 새 방을 엽니다.</p>
          <QuarterDots data={data} quarter={quarter} now={now} />
          <ErrorNote text={error} />
          <button className="btn btn-primary wide" disabled={busy} onClick={() => void run(async () => {
            const { points } = await api.holdBoard(quarter);
            toast(`${quarterName(quarter)} 이사회를 마쳤습니다. ${points}점입니다.`);
            await refresh();
          })}>{quarterName(quarter)} 이사회 열기</button>
        </>
      ) : null}
      {isRuleWindow(now) ? <p className="note">지금은 사규를 고칠 수 있는 기간입니다. <a className="link-btn" href="#rules">사규 고치러 가기</a></p> : null}
      {boards.length ? <Report data={data} now={now} board={boards[0]} /> : null}
      {boards.length > 1 ? <details><summary>지난 이사회 {boards.length - 1}번</summary>{boards.slice(1).map((b) => <Report key={b.id} data={data} now={now} board={b} />)}</details> : null}
    </Win>
  );
}
