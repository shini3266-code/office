import type { CompanyStatus, Draft, Proposal } from "../../data/types";
import { Field, NumberField, Select, TextArea } from "../../ui";

type Props = { draft: Draft; onChange: (d: Draft) => void; status: CompanyStatus; proposals: Proposal[] };

export default function SellForm({ draft, onChange, status, proposals }: Props) {
  const held = status.positions.find((p) => p.ticker === draft.ticker);
  const conditions = status.exit_conditions[draft.ticker] ?? [];
  const nameOf = (ticker: string) => proposals.find((p) => p.ticker === ticker && p.company_name)?.company_name ?? ticker;
  return (
    <>
      <div className="field-grid">
        <Select label="보유 종목" value={draft.ticker}
          onValue={(ticker) => onChange({ ...draft, ticker, company_name: ticker && nameOf(ticker), exit_condition_id: "" })}>
          <option value="">고르세요</option>
          {status.positions.map((p) => <option key={p.ticker} value={p.ticker}>{p.ticker}</option>)}
        </Select>
        <Field label="회사 이름" value={draft.company_name} onValue={(company_name) => onChange({ ...draft, company_name })} />
        <NumberField label="수량" hint={held ? `보유 ${held.quantity}주` : undefined} value={draft.quantity ?? ""} onValue={(quantity) => onChange({ ...draft, quantity })} />
      </div>
      <fieldset className="row-card">
        <legend>미리 정한 조건에 해당하나요?</legend>
        <label className="check">
          <input type="radio" name="exit" checked={!draft.exit_condition_id} onChange={() => onChange({ ...draft, exit_condition_id: "" })} />해당하지 않음 (숙성 후 승인)
        </label>
        {conditions.map((c) => (
          <label className="check" key={c.id}>
            <input type="radio" name="exit" checked={draft.exit_condition_id === c.id} onChange={() => onChange({ ...draft, exit_condition_id: c.id })} />{c.text}
          </label>
        ))}
      </fieldset>
      <TextArea label="파는 이유와 근거" rows={4} value={draft.memo.reason ?? ""} onValue={(reason) => onChange({ ...draft, memo: { ...draft.memo, reason } })} />
    </>
  );
}
