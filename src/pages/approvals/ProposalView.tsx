import { useState } from "react";
import { usd } from "../../data/format";
import { remaining, seoulTime } from "../../data/time";
import type { BuyMemo, CompanyData, Draft, Proposal } from "../../data/types";
import type { Ctx } from "../../data/useCompany";
import { ErrorNote, TextArea, useAction, Win } from "../../ui";
import { displayState } from "./state";

const QUESTION = "직원이 이 근거로 회사 돈을 쓰겠다고 하면 결재해 줄까?";

export function Memo({ draft }: { draft: Draft }) {
  if (draft.side === "sell") return <dl className="memo"><dt>파는 이유와 근거</dt><dd>{draft.memo.reason}</dd></dl>;
  const m = draft.memo as BuyMemo;
  return (
    <dl className="memo">
      <dt>사는 이유</dt><dd><ol>{m.reasons.map((r, i) => <li key={i}>{r}</li>)}</ol></dd>
      <dt>망할 이유와 답변</dt><dd><ol>{m.bear_cases.map((b, i) => <li key={i}><b>{b.risk}</b><br />→ {b.answer}</li>)}</ol></dd>
      <dt>왜 지금인가</dt><dd>{m.why_now}</dd>
      <dt>왜 이 가격인가</dt><dd>{m.why_price}</dd>
      <dt>왜 이 비중인가</dt><dd>{m.why_size}</dd>
      <dt>틀렸다고 인정할 조건</dt><dd><ul>{m.exit_conditions.map((c) => <li key={c.id}>{c.text}</li>)}</ul></dd>
      <dt>최악의 경우</dt><dd>{usd(m.worst_loss_usd)} 손실 · {m.worst_impact}</dd>
    </dl>
  );
}

/** 조건 번호는 "<결재서 번호>:c1" 또는 "holding:c1"이다. 다 팔고 나면 현황에서 빠지므로 결재서에서도 찾는다. */
function exitCondition(data: CompanyData, p: Proposal): string | undefined {
  const [source, id] = p.exit_condition_id!.split(":");
  return data.status.exit_conditions[p.ticker!]?.find((c) => c.id === p.exit_condition_id)?.text
    ?? data.proposals.find((x) => x.id === source)?.draft.memo.exit_conditions?.find((c) => c.id === id)?.text;
}

export default function ProposalView({ api, data, refresh, toast, now, p, onClose, onEdit }: Ctx & { now: Date; p: Proposal; onClose: () => void; onEdit: () => void }) {
  const [answer, setAnswer] = useState("");
  const { busy, error, run } = useAction();
  const state = displayState(p, now);
  const traded = data.trades.some((t) => t.proposal_id === p.id && !t.canceled_at);
  const act = (work: () => Promise<void>, done: string, after = onClose) => void run(async () => { await work(); await refresh(); toast(done); after(); });
  const close = (action: "reject" | "withdraw" | "filled", done: string) => act(() => api.closeProposal(p.id, action, ""), done);

  return (
    <Win title={p.side === "buy" ? "🖋️ 매수 결재서" : "🖋️ 매도 결재서"}>
      <div className="section-heading">
        <h2>{p.ticker} <small>{p.company_name}</small></h2>
        <span className={`mini-badge ${state === "승인 가능" ? "yellow" : state === "승인됨" ? "mint" : "lav"}`}>{state}</span>
      </div>
      <p className="lead">{p.side === "buy" ? `${usd(p.amount_usd)}까지 · 한 주에 최고 ${usd(p.max_price_usd)}` : `${p.quantity}주 매도`}</p>
      <Memo draft={p.draft} />
      {p.exit_condition_id ? (
        <dl className="memo"><dt>해당한 매도 조건 (미리 정한 것이라 숙성을 건너뜀)</dt><dd>{exitCondition(data, p) ?? "조건 기록을 찾을 수 없습니다"}</dd></dl>
      ) : null}
      {p.approval_answer ? <p className="note"><b>{QUESTION}</b><br />{p.approval_answer}</p> : null}

      {state === "숙성 중" ? <p className="note warn">숙성이 끝날 때까지 {remaining(p.ready_at!, now)} 남았습니다. ({seoulTime(p.ready_at!)})</p> : null}
      {state === "승인됨" ? <p className="note">{seoulTime(p.expires_at!)}까지 유효합니다. 증권사에서 매매한 뒤 매매 기록에 적어 주세요.</p> : null}
      {state === "만료" ? <p className="note warn">승인 유효 기간이 지났습니다. 지금 사려면 결재서를 새로 쓰세요.</p> : null}
      {state === "승인 가능" ? <TextArea label={QUESTION} hint="처음부터 다시 읽고 한 줄로 답해 주세요" value={answer} onValue={setAnswer} /> : null}
      <ErrorNote text={error} />
      <div className="btn-row">
        {state === "승인 가능" ? (
          <>
            <button className="btn btn-primary" disabled={busy || !answer.trim()} onClick={() => act(() => api.approveProposal(p.id, answer.trim()), "승인했습니다")}>승인</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => close("reject", "반려했습니다")}>반려</button>
          </>
        ) : null}
        {p.status === "submitted" ? <button className="btn btn-ghost" disabled={busy} onClick={() => act(() => api.reviseProposal(p.id), "고친 뒤 다시 제출해 주세요", onEdit)}>고쳐 쓰기 (숙성 다시 시작)</button> : null}
        {state === "승인됨" ? <a className="btn btn-primary" href="#trades">매매 기록하러 가기</a> : null}
        {p.status === "approved" && traded ? <button className="btn btn-mint" disabled={busy} onClick={() => close("filled", "체결 완료로 정리했습니다")}>체결 완료</button> : null}
        {(p.status === "submitted" || p.status === "approved") && !traded ? <button className="btn btn-ghost" disabled={busy} onClick={() => close("withdraw", "철회했습니다")}>철회</button> : null}
        <button className="btn btn-ghost" onClick={onClose}>목록으로</button>
      </div>
    </Win>
  );
}
