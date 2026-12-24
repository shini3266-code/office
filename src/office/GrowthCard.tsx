import { usd } from "../data/format";
import { BUILDINGS, closingPoints, goalProgress, monthName, operations, quarterMonths, quarterOf, RANKS } from "../data/growth";
import { seoulDate } from "../data/time";
import type { CompanyData } from "../data/types";
import Building from "./Building";

export const signed = (value: string) => (value.startsWith("-") ? usd(value) : `+${usd(value)}`);

/** 그 분기의 달마다 받은 점수 */
export function QuarterDots({ data, quarter, now }: { data: CompanyData; quarter: string; now: Date }) {
  const { closings, status } = data.growth;
  const thisMonth = `${seoulDate(now).slice(0, 7)}-01`;
  const founded = `${seoulDate(new Date(data.company.founded_at)).slice(0, 7)}-01`;
  return (
    <ul className="month-dots">
      {quarterMonths(quarter).map((m) => {
        const c = closings.find((x) => x.month === m);
        const text = c ? `${closingPoints(c)}점` : m < founded ? "창업 전" : m >= thisMonth ? "아직" : m === status.closable_month ? "결산 전" : "결산 없음";
        return <li key={m} className={c ? "on" : ""}>{monthName(m)} {text}</li>;
      })}
    </ul>
  );
}

export default function GrowthCard({ data, now, full = false }: { data: CompanyData; now: Date; full?: boolean }) {
  const s = data.growth.status;
  const { next, goal, pct } = goalProgress(s);
  const quarter = s.board_quarter ?? quarterOf(s.closable_month ?? seoulDate(now));
  const todo = s.closable_month ? `${monthName(s.closable_month)} 결산하기` : s.open_promotion_id ? "새 방 고르기" : s.board_quarter ? "이사회 열기" : null;
  return (
    <section className="win growth-card" aria-label="회사 성장">
      <div className="win-body">
        <Building level={s.building} />
        <div className="growth-info">
          <div className="growth-head"><strong>{BUILDINGS[s.building]}</strong><span className="mini-badge lav">{RANKS[s.rank]}</span></div>
          {next ? (
            <>
              <p className="growth-goal"><span>다음 건물: {next}</span><b>{goal ? `${usd(s.equity)} / ${usd(goal)}` : "목표를 정해 주세요"}</b></p>
              <div className="growth-bar" role="progressbar" aria-label={`${next}까지`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
              {pct === 100 ? <p className="note">목표에 닿았습니다. 월 결산을 마칠 때 확정됩니다.</p> : null}
            </>
          ) : <p className="growth-goal"><span>가장 큰 건물입니다</span><b>{usd(s.equity)}</b></p>}
          <p className="note growth-money">넣은 돈 {usd(s.net_deposits)} · 운용 {signed(operations(s.equity, s.net_deposits))}</p>
          <QuarterDots data={data} quarter={quarter} now={now} />
          {full ? null : (
            <div className="btn-row">
              {todo ? <a className="btn btn-primary" href="#growth">{todo}</a> : null}
              <a className="btn btn-ghost" href="#growth">성장 기록 보기</a>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
