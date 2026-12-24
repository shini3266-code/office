import { useState } from "react";
import { seoulTime } from "../data/time";
import type { Ctx } from "../data/useCompany";
import { ErrorNote, Field, useAction, Win } from "../ui";

const LATE = 3 * 86_400_000;

/** 예약 작업으로 일하는 두 AI 직원의 출입증과 근무 기록 */
export default function StaffDesk({ api, data, refresh, toast, now }: Ctx & { now: Date }) {
  const { has_pass, issued_at } = data.reviewer.status;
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

  const staff = [
    { name: "윤규아 반대 심사역", particle: "이", job: "매일 저녁 8시 38분쯤 승인을 기다리는 매수 결재서에 반론 3개를 남깁니다.", unit: "심사", ...data.reviewer.status },
    { name: "김서연 애널리스트", particle: "가", job: "매일 저녁 7시 38분쯤 대표가 맡긴 종목의 자료를 모읍니다.", unit: "조사", ...data.research.status },
  ];
  const seen = staff.some((s) => s.last_seen_at);
  const late = (at: string | null) => has_pass && at && now.getTime() - Date.parse(at) > LATE;
  return (
    <Win title="🧐 AI 직원">
      <div className="section-heading"><h2>출입증과 근무 기록</h2><span className={`mini-badge ${has_pass ? "mint" : "lav"}`}>{!has_pass ? "출근 전" : seen ? "근무 중" : "첫 출근 전"}</span></div>
      <p className="lead">두 사람이 출입증 하나를 함께 씁니다. 추천과 승인은 하지 않습니다.</p>
      {staff.map((s) => (
        <div key={s.name} role="group" aria-label={s.name}>
          <h3 className="form-title">{s.name}</h3>
          <p className="note">{s.job}</p>
          <dl className="stat-grid">
            <div><dt>이번 달 {s.unit}</dt><dd>{s.used} / {s.month_limit}건</dd></div>
            <div><dt>마지막 방문</dt><dd>{s.last_seen_at ? seoulTime(s.last_seen_at) : "아직 없음"}</dd></div>
          </dl>
          {late(s.last_seen_at ?? issued_at) ? <p className="note warn">{s.name}{s.particle} 3일 넘게 다녀가지 않았습니다. Claude의 예약 작업을 확인해 주세요.</p> : null}
        </div>
      ))}
      {pass ? (
        <>
          <Field label="새 출입증" value={pass} onValue={() => {}} readOnly onFocus={(e) => e.target.select()} />
          <p className="note warn">지금만 볼 수 있습니다. 잃어버리면 다시 만드세요. 대화창에는 붙여 넣지 마세요.</p>
          {copyFailed ? <p className="note warn" role="alert">이 기기에서는 자동으로 복사하지 못했습니다. 위 칸을 길게 눌러 복사해 주세요.</p> : null}
        </>
      ) : null}
      {has_pass && !pass && !seen ? <p className="note">출입증은 다시 볼 수 없습니다. 복사하지 못했다면 다시 만들어 주세요.</p> : null}
      <ErrorNote text={error} />
      {asking ? (
        <>
          <p className="note warn">{asking === "issue" ? "지금 쓰는 출입증은 바로 막혀 두 사람 모두 일을 멈춥니다. Claude에도 새 출입증을 다시 등록해야 합니다." : "두 사람 모두 더는 일하지 못합니다. 남긴 반론과 자료, 기다리는 의뢰는 그대로 있습니다."}</p>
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
