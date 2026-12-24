import type { ReactNode } from "react";
import { seoulDay } from "../../data/time";
import type { CompanyData, ResearchFact, ResearchReport } from "../../data/types";
import { Sources, Win } from "../../ui";
import { isOld, reported, sameTicker, type Reported } from "./research";

/** 이름과 출처가 같은 숫자를 한데 묶는다. */
function grouped(numbers: ResearchReport["numbers"]) {
  const groups: { label: string; rows: ResearchReport["numbers"] }[] = [];
  for (const n of numbers) {
    const last = groups.at(-1);
    if (last && last.label === n.label && JSON.stringify(last.rows[0].sources) === JSON.stringify(n.sources)) last.rows.push(n);
    else groups.push({ label: n.label, rows: [n] });
  }
  return groups;
}

const Part = ({ title, show, children }: { title: string; show: boolean; children: ReactNode }) => (show ? <><h3>{title}</h3>{children}</> : null);
const Facts = ({ facts }: { facts: ResearchFact[] }) => facts.map((f, i) => <div key={i} className="research-fact"><p>{f.text}</p><Sources sources={f.sources} /></div>);

/** 비운 칸은 제목째 숨긴다. */
function Report({ request: { question, report: r } }: { request: Reported }) {
  return (
    <div className="ai-review research-report">
      {question ? <p className="note">궁금한 점: {question}</p> : null}
      <Part title="무엇으로 돈을 버나" show={!!r.business.length}><Facts facts={r.business} /></Part>
      <Part title="숫자" show={!!r.numbers.length}>
        {grouped(r.numbers).map((g, i) => (
          <div key={i} className="research-fact">
            <b>{g.label}</b>
            <dl className="research-numbers">{g.rows.map((n, j) => <div key={j}><dt>{n.period}</dt><dd>{n.value}</dd></div>)}</dl>
            <Sources sources={g.rows[0].sources} />
          </div>
        ))}
      </Part>
      <Part title="최근 6개월에 있었던 일" show={!!r.events.length}>
        {r.events.map((e, i) => <div key={i} className="research-fact"><p><b>{e.date}</b> {e.text}</p><Sources sources={e.sources} /></div>)}
      </Part>
      <Part title="회사가 스스로 밝힌 위험" show={!!r.risks.length}><Facts facts={r.risks} /></Part>
      <Part title="궁금한 점에 대한 답" show={!!r.answer.length}><Facts facts={r.answer} /></Part>
      <Part title="찾지 못한 것" show={!!r.missing.length}><ul className="research-missing">{r.missing.map((m, i) => <li key={i}>{m}</li>)}</ul></Part>
      <p className="ai-caution">AI가 모은 자료라 틀릴 수 있습니다. 판단은 대표가 합니다.</p>
    </div>
  );
}

const Old = ({ request, now }: { request: Reported; now: Date }) => (isOld(request, now) ? <span className="mini-badge lav">오래된 자료</span> : null);

export default function ResearchView({ request, now, onClose, onWrite }: { request: Reported; now: Date; onClose: () => void; onWrite: () => void }) {
  return (
    <Win title="🔎 조사 자료">
      <div className="section-heading"><h2>{request.ticker} <small>{request.company_name}</small></h2><Old request={request} now={now} /></div>
      <p className="lead">김서연 애널리스트 · {seoulDay(request.reported_at)}</p>
      <Report request={request} />
      <div className="btn-row">
        <button className="btn btn-primary" onClick={onWrite}>이 종목으로 결재서 쓰기</button>
        <button className="btn btn-ghost" onClick={onClose}>목록으로</button>
      </div>
    </Win>
  );
}

/** 매수 결재서에 접어 붙이는, 같은 종목의 가장 최근 자료 */
export function ResearchFold({ data, ticker, now }: { data: CompanyData; ticker: string; now: Date }) {
  const latest = reported(data).find((r) => sameTicker(r.ticker, ticker));
  if (!latest) return null;
  return (
    <details>
      <summary>🔎 김서연의 조사 자료 · {seoulDay(latest.reported_at)} <Old request={latest} now={now} /></summary>
      <Report request={latest} />
    </details>
  );
}
