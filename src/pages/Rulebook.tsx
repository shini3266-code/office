import { useState } from "react";
import { clean, num } from "../data/format";
import { isRuleWindow, nextRuleWindow, seoulDay } from "../data/time";
import type { RuleSet } from "../data/types";
import type { Ctx } from "../data/useCompany";
import { ErrorNote, useAction, Win } from "../ui";
import ReviewerDesk from "./ReviewerDesk";
import RuleFields, { RULE_KEYS, RULE_LABELS, type RuleDraft } from "./RuleFields";

const FIXED = [
  ["결재서 없이는 매수 금지", "빈칸이 하나라도 있으면 반려합니다."],
  ["공매도 금지", "보유한 주식만 팝니다."],
  ["빚으로 투자 금지", "신용, 미수, 대출금은 쓰지 않습니다."],
  ["이해하지 못하는 사업 제외", "무엇으로 돈을 버는지 설명할 수 있어야 합니다."],
];
const toDraft = (r: RuleSet) => Object.fromEntries(RULE_KEYS.map((k) => [k, String(r[k])])) as RuleDraft;

export default function Rulebook(props: Ctx & { now: Date }) {
  const { api, data, refresh, toast, now } = props;
  const [current, ...past] = data.rules;
  const [draft, setDraft] = useState(() => toDraft(current));
  const { busy, error, run } = useAction();
  const open = isRuleWindow(now);

  return (
    <div className="page-grid">
      <Win title="📕 사규집">
        <div className="section-heading"><h2>제{current.version}판</h2><span className="mini-badge lav">{seoulDay(current.effective_at)} 시행</span></div>
        <dl className="rule-list">
          {RULE_KEYS.map((k) => (
            <div key={k}><dt>{RULE_LABELS[k][0]}</dt><dd>{num(String(current[k]))}{RULE_LABELS[k][1]}</dd><small>{RULE_LABELS[k][2]}</small></div>
          ))}
        </dl>
        <ul className="fixed-rules">{FIXED.map(([t, d]) => <li key={t}><b>{t}</b><small>{d}</small></li>)}</ul>
      </Win>
      <Win title="✏️ 사규 개정">
        {open ? (
          <form onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.amendRules(Object.fromEntries(RULE_KEYS.map((k) => [k, clean(draft[k])])));
              await refresh();
              toast("새 사규를 시행합니다");
            });
          }}>
            <p className="note">지금은 개정 기간입니다. 손실이 난 직후라면 하루 더 생각해 보세요.</p>
            <RuleFields value={draft} onChange={setDraft} />
            <ErrorNote text={error} />
            <button className="btn btn-primary" disabled={busy}>사규 개정</button>
          </form>
        ) : (
          <p className="lead">사규는 분기 첫 7일에만 고칩니다. 다음 개정 가능일은 {nextRuleWindow(now)}입니다.</p>
        )}
        {past.length ? (
          <>
            <h3 className="form-title">지난 사규</h3>
            <ul className="history">{past.map((r) => (
              <li key={r.id}><b>제{r.version}판</b> {seoulDay(r.effective_at)} · 한도 {num(r.max_position_pct)}% · 숙성 {r.maturation_hours}시간 · 매수 중단 {num(r.drawdown_pct)}%</li>
            ))}</ul>
          </>
        ) : null}
      </Win>
      <ReviewerDesk {...props} />
    </div>
  );
}
