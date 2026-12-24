import { useRef, useState } from "react";
import type { Api } from "../data/api";
import { clean } from "../data/format";
import { seoulDate } from "../data/time";
import type { CashFlowInput, HoldingInput } from "../data/types";
import { ErrorNote, Field, Notice, NumberField, useAction, useRequestId, Win } from "../ui";
import HoldingRows, { cleanHoldings } from "./HoldingRows";
import RuleFields, { DEFAULT_RULES, RULE_KEYS } from "./RuleFields";

/** founded: 회사는 만들었지만 자금을 아직 넣지 못한 상태 */
export default function Founding({ api, founded, onDone }: { api: Api; founded: boolean; onDone: () => void | Promise<void> }) {
  const [name, setName] = useState("");
  const [rules, setRules] = useState(DEFAULT_RULES);
  const [cash, setCash] = useState("");
  const [krw, setKrw] = useState("");
  const [holdings, setHoldings] = useState<HoldingInput[]>([]);
  const { busy, error, run } = useAction();
  // 중간에 실패하면 끝난 단계는 건너뛰고 이어 간다.
  const done = useRef({ found: founded, cash: false, inherited: false });
  const cashRequest = useRequestId();
  const holdingRequest = useRequestId();

  const submit = () => run(async () => {
    const amount = clean(cash);
    const list = cleanHoldings(holdings);
    if (!amount && !list.length) throw new Notice("시작 현금이나 보유 종목 가운데 하나는 있어야 합니다.");
    if (!done.current.found) {
      await api.foundCompany(name.trim(), Object.fromEntries(RULE_KEYS.map((k) => [k, clean(rules[k])])));
      done.current.found = true;
    }
    if (amount && !done.current.cash) {
      const flow: CashFlowInput = { kind: "deposit", usd_amount: amount, krw_amount: clean(krw), occurred_on: seoulDate() };
      await api.recordCashFlow(flow, cashRequest.idFor(flow));
      done.current.cash = true;
    }
    if (list.length && !done.current.inherited) {
      await api.recordInherited(list, holdingRequest.idFor(list));
      done.current.inherited = true;
    }
    await onDone();
  });

  return (
    <Win title="🏢 창업 신고서" className="narrow">
      <h1 className="page-title">{founded ? "회사에 첫 자금을 넣어 주세요" : "나의 1인 투자회사를 세웁니다"}</h1>
      <p className="lead">첫 번째 임무는 폐업하지 않는 것입니다. 잃어도 생활이 흔들리지 않는 돈만 넣어 주세요.</p>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {founded ? null : (
          <>
            <Field label="회사 이름" maxLength={40} required value={name} onValue={setName} />
            <h2 className="form-title">사규</h2>
            <p className="note">창업한 뒤에는 분기 첫 7일에만 고칠 수 있습니다.</p>
            <RuleFields value={rules} onChange={setRules} />
          </>
        )}
        <h2 className="form-title">자본금</h2>
        <div className="field-grid">
          <NumberField label="시작 현금 (달러)" value={cash} onValue={setCash} />
          <NumberField label="환전에 쓴 원화 (선택)" value={krw} onValue={setKrw} />
        </div>
        <h2 className="form-title">이미 보유한 미국 주식</h2>
        <p className="note">위반으로 세지 않습니다. 다만 보유 이유와 매도 조건을 적기 전에는 더 살 수 없습니다.</p>
        <HoldingRows rows={holdings} onChange={setHoldings} />
        <ErrorNote text={error} />
        <button className="btn btn-primary wide" disabled={busy}>{busy ? "등기 중…" : "창업하기"}</button>
      </form>
    </Win>
  );
}
