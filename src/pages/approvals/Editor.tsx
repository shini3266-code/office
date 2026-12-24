import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../../data/errors";
import type { Draft } from "../../data/types";
import type { Ctx } from "../../data/useCompany";
import { ErrorNote, useAction, Win } from "../../ui";
import AiReview from "./AiReview";
import BuyForm from "./BuyForm";
import { dropLocal, keepLocal } from "./drafts";
import { ResearchFold } from "./ResearchReport";
import SellForm from "./SellForm";
import { normalize, review, type Finding } from "./state";

const SAVE_DELAY = 1000;

export default function Editor({ api, data, refresh, toast, now, id, initial, base, onClose }: Ctx & { now: Date; id: string; initial: Draft; base: string | null; onClose: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [saveState, setSaveState] = useState("");
  const [findings, setFindings] = useState<Finding[]>([]);
  const { busy, error, run } = useAction();
  const latest = useRef(initial);
  const dirty = useRef(false);
  const savedAt = useRef(base);
  const [discarding, setDiscarding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** 앞선 저장이 끝난 뒤 가장 최근 글을 저장한다. */
  const save = () => {
    clearTimeout(timer.current);
    const work = queue.current.catch(() => {}).then(async () => {
      const saving = latest.current;
      setSaveState("저장 중…");
      try {
        savedAt.current = await api.saveDraft(id, normalize(saving));
      } catch (e) {
        setSaveState(`저장하지 못했습니다. 이 기기에는 남아 있습니다. ${errorMessage(e)}`);
        throw e;
      }
      if (latest.current === saving) {
        dirty.current = false;
        dropLocal(id);
        setSaveState("저장됨");
      } else keepLocal(id, latest.current, savedAt.current);
    });
    queue.current = work;
    return work;
  };

  const change = (next: Draft) => {
    latest.current = next;
    dirty.current = true;
    setDraft(next);
    setSaveState("");
    keepLocal(id, next, savedAt.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save().catch(() => {}), SAVE_DELAY);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const submit = () => {
    const found = review(draft);
    setFindings(found);
    if (found.length) return;
    void run(async () => {
      await save();
      await api.submitProposal(id);
      dropLocal(id);
      await refresh();
      toast(draft.exit_condition_id ? "미리 정한 조건이라 바로 승인할 수 있습니다" : "제출했습니다. 내일 다시 읽어 보세요");
      onClose();
    });
  };
  const close = async () => {
    if (dirty.current) await save().catch(() => {});
    await refresh();
    onClose();
  };

  const discard = () => run(async () => {
    clearTimeout(timer.current);
    await queue.current.catch(() => {});
    if (savedAt.current) await api.closeProposal(id, "withdraw", "쓰다가 버림");
    dropLocal(id);
    await refresh();
    toast("결재서를 버렸습니다");
    onClose();
  });

  const instant = draft.side === "sell" && draft.exit_condition_id;
  const hours = data.rules[0].maturation_hours;
  return (
    <Win title={draft.side === "buy" ? "🖋️ 매수 결재서" : "🖋️ 매도 결재서"}>
      <AiReview data={data} proposalId={id} submittedAt={null} />
      {draft.side === "buy" ? <ResearchFold data={data} ticker={draft.ticker} now={now} /> : null}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {draft.side === "buy"
          ? <BuyForm draft={draft} onChange={change} status={data.status} rules={data.rules[0]} />
          : <SellForm draft={draft} onChange={change} status={data.status} proposals={data.proposals} />}
        {findings.length ? (
          <section className="note warn" aria-label="임원 검토 의견">
            <b>반려: 빈칸이 있습니다</b>
            <ul>{findings.map((f) => <li key={f.field}><b>{f.officer}</b> {f.text}</li>)}</ul>
          </section>
        ) : null}
        <ErrorNote text={error} />
        <p className="save-state" role="status">{saveState}</p>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{instant ? "제출 (바로 승인 가능)" : `제출하고 ${hours}시간 숙성`}</button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void close()}>목록으로</button>
          {discarding
            ? <button type="button" className="btn" disabled={busy} onClick={() => void discard()}>정말 버리기</button>
            : <button type="button" className="link-btn" onClick={() => setDiscarding(true)}>결재서 버리기</button>}
        </div>
      </form>
    </Win>
  );
}
