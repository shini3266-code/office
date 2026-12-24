import { num, usd } from "../../data/format";
import type { BuyMemo, CompanyStatus, Draft, RuleSet } from "../../data/types";
import { Field, NumberField, TextArea } from "../../ui";
import { previewWeight } from "./state";

type Props = { draft: Draft; onChange: (d: Draft) => void; status: CompanyStatus; rules: RuleSet };

export default function BuyForm({ draft, onChange, status, rules }: Props) {
  const m = draft.memo as BuyMemo;
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const memo = (patch: Partial<BuyMemo>) => onChange({ ...draft, memo: { ...m, ...patch } });
  const at = <T,>(list: T[], i: number, next: T) => list.map((v, j) => (j === i ? next : v));
  const weight = previewWeight(draft, status);

  return (
    <>
      {status.buy_blocked ? <p className="note warn">신규 매수가 멈춘 상태입니다. 원인 점검서를 쓰기 전에는 제출할 수 없습니다.</p> : null}
      <div className="field-grid">
        <Field label="티커" placeholder="AAPL" autoCapitalize="characters" maxLength={10} value={draft.ticker} onValue={(ticker) => set({ ticker })} />
        <Field label="회사 이름" value={draft.company_name} onValue={(company_name) => set({ company_name })} />
        <NumberField label="금액 (달러)" hint={`쓸 수 있는 현금 ${usd(status.available_cash)}`} value={draft.amount_usd ?? ""} onValue={(amount_usd) => set({ amount_usd })} />
        <NumberField label="최고 매수 단가 (달러)" hint="이보다 비싸게 사면 사고로 기록됩니다" value={draft.max_price_usd ?? ""} onValue={(max_price_usd) => set({ max_price_usd })} />
      </div>
      {weight ? (
        <p className={`note ${Number(weight) > Number(rules.max_position_pct) ? "warn" : ""}`}>
          예상 비중 {weight}% · 사규 한도 {num(rules.max_position_pct)}%
        </p>
      ) : null}

      <h3 className="form-title">애널리스트: 왜 사나요?</h3>
      {m.reasons.map((v, i) => <TextArea key={i} label={`사는 이유 ${i + 1}`} value={v} onValue={(t) => memo({ reasons: at(m.reasons, i, t) })} />)}

      <h3 className="form-title">반대 심사역: 이 주식이 망할 이유는?</h3>
      {m.bear_cases.map((b, i) => (
        <div className="row-card" key={i}>
          <TextArea label={`망할 이유 ${i + 1}`} value={b.risk} onValue={(risk) => memo({ bear_cases: at(m.bear_cases, i, { ...b, risk }) })} />
          <TextArea label={`${i + 1}번에 대한 답변`} value={b.answer} onValue={(answer) => memo({ bear_cases: at(m.bear_cases, i, { ...b, answer }) })} />
        </div>
      ))}

      <h3 className="form-title">투자위원장: 세 가지만 묻겠습니다</h3>
      <TextArea label="왜 지금인가요?" value={m.why_now} onValue={(why_now) => memo({ why_now })} />
      <TextArea label="왜 이 가격인가요?" value={m.why_price} onValue={(why_price) => memo({ why_price })} />
      <TextArea label="왜 이 비중인가요?" value={m.why_size} onValue={(why_size) => memo({ why_size })} />

      <h3 className="form-title">리스크 관리자: 틀렸을 때를 정합시다</h3>
      {m.exit_conditions.map((c, i) => (
        <TextArea key={c.id} label={`틀렸다고 인정할 조건 ${i + 1}`} hint={i ? undefined : "나중에 이 조건에 해당하면 24시간을 기다리지 않고 팔 수 있습니다"}
          value={c.text} onValue={(text) => memo({ exit_conditions: at(m.exit_conditions, i, { ...c, text }) })} />
      ))}
      <button type="button" className="link-btn"
        onClick={() => memo({ exit_conditions: [...m.exit_conditions, { id: `c${Math.max(0, ...m.exit_conditions.map((c) => Number(c.id.slice(1)) || 0)) + 1}`, text: "" }] })}>
        조건 추가
      </button>
      <div className="field-grid">
        <NumberField label="최악의 경우 손실액 (달러)" value={m.worst_loss_usd} onValue={(worst_loss_usd) => memo({ worst_loss_usd })} />
        <Field label="회사가 받을 타격" value={m.worst_impact} onValue={(worst_impact) => memo({ worst_impact })} />
      </div>
      <label className="check"><input type="checkbox" checked={m.no_debt} onChange={(e) => memo({ no_debt: e.target.checked })} />빌린 돈이 아닙니다</label>
      <label className="check"><input type="checkbox" checked={m.understand} onChange={(e) => memo({ understand: e.target.checked })} />이 회사가 무엇으로 돈을 버는지 설명할 수 있습니다</label>
    </>
  );
}
