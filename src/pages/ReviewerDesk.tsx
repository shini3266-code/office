import { useState } from "react";
import { seoulTime } from "../data/time";
import type { Ctx } from "../data/useCompany";
import { ErrorNote, Field, useAction, Win } from "../ui";

const LATE = 3 * 86_400_000;

/** 예약 작업으로 일하는 AI 심사역의 출입증과 근무 기록 */
export default function ReviewerDesk({ api, data, refresh, toast, now }: Ctx & { now: Date }) {
  const { has_pass, issued_at, last_seen_at, used, month_limit } = data.reviewer.status;
  // 새 출입증은 이 화면에만 두고 기기에 저장하지 않는다
  const [pass, setPass] = useState("");
  const [asking, setAsking] = useState<"issue" | "revoke">();
  const [copyFailed, setCopyFailed] = useState(false);
  const { busy, error, run } = useAction();

  const issue = () => run(async () => {
    setAsking(undefined);
    setPass(await api.issueReviewerPass());
    setCopyFailed(false);
    await refresh();
  });
  const revoke = () => run(async () => {
    setAsking(undefined);
    await api.revokeReviewerPass();
    setPass("");
    await refresh();
    toast("출입증을 없앴습니다");
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pass);
      setCopyFailed(false);
      toast("복사했습니다");
    } catch {
      setCopyFailed(true);
    }
  };

  const since = last_seen_at ?? issued_at;
  const late = has_pass && since && now.getTime() - Date.parse(since) > LATE;
  return (
    <Win title="🧐 AI 심사역">
      <div className="section-heading"><h2>윤규아 반대 심사역</h2><span className={`mini-badge ${has_pass ? "mint" : "lav"}`}>{!has_pass ? "출근 전" : last_seen_at ? "근무 중" : "첫 출근 전"}</span></div>
      <p className="lead">매일 저녁 승인을 기다리는 매수 결재서를 읽고 반론 3개를 남깁니다. 추천과 승인은 하지 않습니다.</p>
      <dl className="stat-grid">
        <div><dt>이번 달 심사</dt><dd>{used} / {month_limit}건</dd></div>
        <div><dt>마지막 방문</dt><dd>{last_seen_at ? seoulTime(last_seen_at) : "아직 없음"}</dd></div>
      </dl>
      {late ? <p className="note warn">3일 넘게 다녀가지 않았습니다. Claude의 예약 작업을 확인해 주세요.</p> : null}
      {pass ? (
        <>
          <Field label="새 출입증" value={pass} onValue={() => {}} readOnly onFocus={(e) => e.target.select()} />
          <p className="note warn">지금만 볼 수 있습니다. 잃어버리면 다시 만드세요. 대화창에는 붙여 넣지 마세요.</p>
          {copyFailed ? <p className="note warn" role="alert">이 기기에서는 자동으로 복사하지 못했습니다. 위 칸을 길게 눌러 복사해 주세요.</p> : null}
        </>
      ) : null}
      {has_pass && !pass && !last_seen_at ? <p className="note">출입증은 다시 볼 수 없습니다. 복사하지 못했다면 다시 만들어 주세요.</p> : null}
      <ErrorNote text={error} />
      {asking ? (
        <>
          <p className="note warn">{asking === "issue" ? "지금 쓰는 출입증은 바로 막힙니다. Claude에도 새 출입증을 다시 등록해야 합니다." : "AI 심사역이 더는 결재서를 읽지 못합니다. 남긴 반론은 그대로 있습니다."}</p>
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy} onClick={() => void (asking === "issue" ? issue() : revoke())}>{asking === "issue" ? "정말 다시 만들기" : "정말 없애기"}</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setAsking(undefined)}>그대로 두기</button>
          </div>
        </>
      ) : (
        <div className="btn-row">
          {pass ? <button className="btn btn-primary" onClick={() => void copy()}>복사</button> : null}
          {has_pass || pass ? (
            <>
              <button className="btn btn-ghost" disabled={busy} onClick={() => setAsking("issue")}>출입증 다시 만들기</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => setAsking("revoke")}>출입증 없애기</button>
            </>
          ) : <button className="btn btn-primary" disabled={busy} onClick={() => void issue()}>출입증 만들기</button>}
        </div>
      )}
    </Win>
  );
}
