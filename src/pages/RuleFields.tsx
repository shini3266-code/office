import type { Rules } from "../data/types";
import { NumberField } from "../ui";

export type RuleDraft = Record<keyof Rules, string>;
export const DEFAULT_RULES: RuleDraft = {
  max_position_pct: "10", maturation_hours: "24", drawdown_pct: "15", approval_valid_days: "7", price_valid_days: "7",
};
export const RULE_LABELS: Record<keyof Rules, [label: string, unit: string, hint: string]> = {
  max_position_pct: ["한 종목 한도", "%", "순자산에서 한 종목이 차지할 수 있는 최대 비중"],
  maturation_hours: ["숙성 시간", "시간", "결재서를 쓰고 승인까지 기다리는 시간. 24시간보다 짧을 수 없습니다"],
  drawdown_pct: ["신규 매수 중단", "%", "최고점에서 이만큼 줄면 새로 사지 않고 원인을 점검합니다"],
  approval_valid_days: ["승인 유효 기간", "일", "승인하고 이 기간 안에 사지 않으면 다시 결재합니다"],
  price_valid_days: ["현재가 유효 기간", "일", "현재가가 이보다 오래되면 결재 전에 갱신합니다"],
};
export const RULE_KEYS = Object.keys(RULE_LABELS) as (keyof Rules)[];

export default function RuleFields({ value, onChange }: { value: RuleDraft; onChange: (next: RuleDraft) => void }) {
  return (
    <div className="field-grid">
      {RULE_KEYS.map((k) => (
        <NumberField key={k} label={`${RULE_LABELS[k][0]} (${RULE_LABELS[k][1]})`} hint={RULE_LABELS[k][2]}
          value={value[k]} onValue={(v) => onChange({ ...value, [k]: v })} />
      ))}
    </div>
  );
}
