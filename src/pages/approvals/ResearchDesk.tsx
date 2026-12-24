import { useState } from "react";
import { seoulDay } from "../../data/time";
import type { Ctx } from "../../data/useCompany";
import { ErrorNote, Field, TextArea, useAction, useRequestId, Win } from "../../ui";
import { isOld, reported, waiting, waitText, type Reported } from "./research";

const RECENT = 5;

/** 관심 종목의 조사를 맡기고, 온 자료를 고르는 칸 */
export default function ResearchDesk({ api, data, refresh, toast, now, onRead }: Ctx & { now: Date; onRead: (id: string) => void }) {
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [question, setQuestion] = useState("");
  const [canceling, setCanceling] = useState("");
  const { busy, error, run } = useAction();
  const request = useRequestId();
  const queue = waiting(data);
  const reports = reported(data);

  const ask = () => run(async () => {
    const args = [ticker.trim().toUpperCase(), name.trim(), question.trim()] as const;
    try {
      await api.requestResearch(request.idFor(args), ...args);
    } catch (e) {
      await refresh(); // 답만 못 받고 저장됐을 수 있다
      throw e;
    }
    request.done();
    setTicker("");
    setName("");
    setQuestion("");
    await refresh();
    toast("조사를 맡겼습니다");
  });
  const cancel = (id: string) => run(async () => {
    await api.cancelResearch(id);
    request.done(); // 취소한 의뢰의 번호를 다시 쓰지 않는다
    setCanceling("");
    await refresh();
    toast("의뢰를 취소했습니다");
  });

  const list = (rows: Reported[], label: string) => (
    <ul className="card-list" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id}>
          <button onClick={() => onRead(r.id)}>
            <span className={`mini-badge ${isOld(r, now) ? "lav" : "mint"}`}>{isOld(r, now) ? "오래된 자료" : "자료 도착"}</span>
            <b>{r.ticker} {r.company_name}</b>
            <small>{seoulDay(r.reported_at)}</small>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <Win title="🔎 조사 의뢰" label="조사 의뢰">
      <div className="section-heading"><h2>관심 종목 조사</h2></div>
      <p className="lead">김서연 애널리스트가 매일 저녁 7시 38분쯤 공시와 웹을 찾아 출처가 붙은 자료를 남깁니다. 추천은 하지 않습니다.</p>
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <div className="field-grid">
          <Field label="티커" placeholder="COST" autoCapitalize="characters" maxLength={10} value={ticker} onValue={setTicker} />
          <Field label="회사 이름" maxLength={200} value={name} onValue={setName} />
        </div>
        <TextArea label="궁금한 점 (선택)" hint="궁금한 점은 Claude로 전달됩니다. 금액은 적지 마세요." maxLength={200} value={question} onValue={setQuestion} />
        <ErrorNote text={error} />
        <div className="btn-row"><button className="btn btn-primary" disabled={busy || !ticker.trim() || !name.trim()}>조사 맡기기</button></div>
      </form>
      {queue.length && !data.reviewer.status.has_pass ? <p className="note research-off"><a className="link-btn" href="#rules">사규집에서 AI 직원 등록하기</a></p> : null}
      {queue.length ? (
        <ul className="records research-queue" aria-label="기다리는 의뢰">
          {queue.map((r, i) => (
            <li key={r.id}>
              <div><b>{r.ticker}</b> {r.company_name}<small>{data.reviewer.status.has_pass ? waitText(data.research, i, now) : "AI 직원이 아직 출근하지 않았습니다"}</small></div>
              {canceling === r.id
                ? <button className="btn" disabled={busy} aria-label={`${r.ticker} 의뢰 정말 취소`} onClick={() => void cancel(r.id)}>정말 취소</button>
                : <button className="link-btn" disabled={busy} aria-label={`${r.ticker} 의뢰 취소`} onClick={() => setCanceling(r.id)}>취소</button>}
            </li>
          ))}
        </ul>
      ) : null}
      {reports.length ? list(reports.slice(0, RECENT), "조사 자료") : null}
      {reports.length > RECENT ? <details><summary>지난 자료 {reports.length - RECENT}건</summary>{list(reports.slice(RECENT), "지난 자료")}</details> : null}
    </Win>
  );
}
