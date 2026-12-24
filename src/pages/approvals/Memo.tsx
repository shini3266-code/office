import { usd } from "../../data/format";
import type { BuyMemo, Draft } from "../../data/types";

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
