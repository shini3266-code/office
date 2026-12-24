import { seoulTime } from "../../data/time";
import type { AiReviewRow, CompanyData, ReviewField, ReviewPoint } from "../../data/types";
import { Memo } from "./Memo";

const FIELDS: Record<ReviewField, string> = {
  reasons: "사는 이유", why_now: "왜 지금", why_price: "왜 이 가격", why_size: "왜 이 비중", bear_cases: "망할 이유",
  exit_conditions: "매도 조건", worst_case: "최악의 경우", overall: "전체",
};

const Points = ({ points }: { points: ReviewPoint[] }) => (
  <ol className="ai-points">
    {points.map((p, i) => (
      <li key={i}>
        <span className="mini-badge lav">{FIELDS[p.field]}</span> <b>{p.claim}</b>
        <p>{p.detail}</p>
        {p.sources.map((s, j) => (
          <p key={j} className="ai-source">
            🔗 {/^https:\/\//.test(s.url) ? <a className="link-btn" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> : s.title}{" "}
            <small>{s.opened ? "원문 확인" : "검색 결과로만 확인"}</small>
          </p>
        ))}
      </li>
    ))}
  </ol>
);

/** 지금 제출한 글에 대한 반론. 고쳐 쓰는 중이면(submittedAt이 null) 가장 최근 반론을 보여준다. */
export default function AiReview({ data, proposalId, submittedAt }: { data: CompanyData; proposalId: string; submittedAt: string | null }) {
  const { status, reviews } = data.reviewer;
  const mine = reviews.filter((r) => r.proposal_id === proposalId);
  const current: AiReviewRow | undefined = submittedAt === null ? mine[0] : mine.find((r) => r.submitted_at === submittedAt);
  const past = mine.filter((r) => r !== current);
  const waiting = data.proposals.some((p) => p.id === proposalId && p.side === "buy" && p.status === "submitted");
  if (!mine.length && !waiting) return null;
  return (
    <section className="ai-review" aria-label="반대 심사역의 반론">
      <h3>🧐 반대 심사역의 반론 {current ? <small>AI · {seoulTime(current.created_at)}</small> : null}</h3>
      {current ? <Points points={current.points} />
        : !waiting ? <p>이번 제출에 남긴 반론은 없습니다.</p>
        : !status.has_pass ? <p>AI 심사역이 아직 출근하지 않았습니다. <a className="link-btn" href="#rules">AI 심사역 등록하기</a></p>
        : status.used >= status.month_limit ? <p>이번 달 심사 {status.month_limit}건을 모두 썼습니다.</p>
        : <p>반대 심사역이 매일 저녁 8시 38분쯤 읽습니다. 반론이 없어도 승인할 수 있습니다.</p>}
      {past.length ? (
        <details>
          <summary>지난 반론 {past.length}건</summary>
          {past.map((r) => (
            <div key={r.id} className="ai-past">
              <p className="note">{seoulTime(r.submitted_at)}에 제출한 글에 대한 반론입니다.</p>
              <Points points={r.points} />
              <details><summary>그때 제출한 글</summary><Memo draft={{ side: "buy", ...r.snapshot }} /></details>
            </div>
          ))}
        </details>
      ) : null}
      {mine.length ? <p className="ai-caution">AI가 쓴 글이라 틀릴 수 있습니다. 승인은 대표가 합니다.</p> : null}
    </section>
  );
}
