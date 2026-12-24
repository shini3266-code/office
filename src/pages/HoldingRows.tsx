import { clean } from "../data/format";
import type { HoldingInput } from "../data/types";
import { Field, NumberField } from "../ui";

export const EMPTY_HOLDING: HoldingInput = { ticker: "", quantity: "", avg_cost: "", price: "" };
export const cleanHoldings = (rows: HoldingInput[]): HoldingInput[] =>
  rows.filter((r) => Object.values(r).some((v) => v.trim())).map((r) => ({
    ticker: r.ticker.trim().toUpperCase(), quantity: clean(r.quantity), avg_cost: clean(r.avg_cost), price: clean(r.price),
  }));

export default function HoldingRows({ rows, onChange }: { rows: HoldingInput[]; onChange: (rows: HoldingInput[]) => void }) {
  const set = (i: number, patch: Partial<HoldingInput>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <>
      {rows.map((r, i) => (
        <fieldset className="row-card" key={i} aria-label={`보유 종목 ${i + 1}`}>
          <div className="field-grid">
            <Field label="티커" placeholder="AAPL" autoCapitalize="characters" value={r.ticker} onValue={(ticker) => set(i, { ticker })} />
            <NumberField label="수량" value={r.quantity} onValue={(quantity) => set(i, { quantity })} />
            <NumberField label="평균 단가 (달러)" value={r.avg_cost} onValue={(avg_cost) => set(i, { avg_cost })} />
            <NumberField label="현재가 (달러)" value={r.price} onValue={(price) => set(i, { price })} />
          </div>
          <button type="button" className="link-btn" onClick={() => onChange(rows.filter((_, j) => j !== i))}>이 줄 빼기</button>
        </fieldset>
      ))}
      <button type="button" className="btn btn-ghost" onClick={() => onChange([...rows, EMPTY_HOLDING])}>보유 종목 추가</button>
    </>
  );
}
