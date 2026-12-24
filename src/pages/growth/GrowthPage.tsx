import { useState } from "react";
import { clean, usd } from "../../data/format";
import { closingPoints, monthName, TO_BUILDING } from "../../data/growth";
import { nextRuleWindow } from "../../data/time";
import type { Goals } from "../../data/types";
import type { Ctx } from "../../data/useCompany";
import GrowthCard from "../../office/GrowthCard";
import { ErrorNote, NumberField, useAction, Win } from "../../ui";
import Board, { RoomPicker } from "./Board";
import Closing, { Leftovers, type ClosingResult } from "./Closing";
import Rooms from "./Rooms";

export type PageProps = Ctx & { now: Date };

function GoalForm({ api, data, refresh, toast }: Ctx) {
  const { goals, suggested_goals, building } = data.growth.status;
  const [f, setF] = useState<Goals>(goals ?? suggested_goals ?? { office: "", floor: "", hq: "" });
  const { busy, error, run } = useAction();
  const fields = [["office", "사무실"], ["floor", "한 층"], ["hq", "사옥"]] as const;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(async () => {
      await api.setBuildingGoals({ office: clean(f.office), floor: clean(f.floor), hq: clean(f.hq) });
      toast("건물 목표를 저장했습니다");
      await refresh();
    }); }}>
      <div className="field-grid">
        {fields.map(([k, name], i) => <NumberField key={k} label={`${name} 목표 (달러)`} value={f[k]} readOnly={i < building} onValue={(v) => setF({ ...f, [k]: v })} />)}
      </div>
      <ErrorNote text={error} />
      <button className="btn btn-primary" disabled={busy}>목표 저장</button>
    </form>
  );
}

function Result({ result, moved }: { result: ClosingResult; moved: boolean }) {
  const name = monthName(result.month);
  const stamps = [["결산", result.points_close], ["복기", result.points_review], ["사고 처리", result.points_accident]] as const;
  return (
    <Win title={`✅ ${name} 결산 완료`}>
      <ul className="stamps" aria-label={`${name} 결산 점수`}>
        {stamps.map(([label, points]) => <li key={label} className={points ? "on" : ""}><span>{label}</span><b>{points}점</b></li>)}
      </ul>
      <p className="stamp-total">{name}은 {closingPoints(result)}점입니다</p>
      {moved ? <p className="stamp-moved">🏢 건물이 {TO_BUILDING[result.building]} 커졌습니다</p> : null}
    </Win>
  );
}

export default function GrowthPage(props: PageProps) {
  const { data, now } = props;
  const s = data.growth.status;
  const [done, setDone] = useState<{ result: ClosingResult; moved: boolean }>();
  return (
    <div className="stack narrow">
      <div className="section-heading growth-title"><h2 className="page-title">회사 성장</h2><a className="btn btn-ghost" href="#office">← 오피스</a></div>
      <GrowthCard data={data} now={now} full />
      {done ? <Result {...done} /> : null}
      {s.open_promotion_id ? <RoomPicker {...props} promotionId={s.open_promotion_id} /> : null}
      {s.goals ? null : (
        <Win title="🎯 건물 목표 정하기">
          <p className="lead">순자산이 목표에 닿으면 월 결산 때 건물이 커집니다. 한 번 얻은 건물은 순자산이 줄어도 그대로입니다.</p>
          <GoalForm {...props} />
          <p className="note">다음부터는 분기 첫 7일에만 바꿀 수 있습니다.</p>
        </Win>
      )}
      {s.goals && s.closable_month
        ? <Closing key={s.closable_month} {...props} month={s.closable_month} onDone={(result) => setDone({ result, moved: result.building > s.building })} />
        : <Leftovers {...props} />}
      <Board {...props} />
      <Rooms {...props} />
      {s.goals ? (
        <Win title="🎯 건물 목표">
          <p className="note">사무실 {usd(s.goals.office)} · 한 층 {usd(s.goals.floor)} · 사옥 {usd(s.goals.hq)}</p>
          {s.can_change_goals
            ? <details><summary>목표 바꾸기</summary><GoalForm key={JSON.stringify(s.goals)} {...props} /></details>
            : <p className="note">{nextRuleWindow(now)}부터 7일 동안 바꿀 수 있습니다.</p>}
        </Win>
      ) : null}
    </div>
  );
}
