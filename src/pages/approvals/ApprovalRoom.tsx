import { useEffect, useState } from "react";
import { usd } from "../../data/format";
import { remaining, seoulTime } from "../../data/time";
import type { Draft, Proposal, ResearchRequest, Side } from "../../data/types";
import type { Ctx } from "../../data/useCompany";
import { Win } from "../../ui";
import { dropLocal, keepLocal, localDrafts } from "./drafts";
import Editor from "./Editor";
import { Memo } from "./Memo";
import ProposalView from "./ProposalView";
import ResearchDesk from "./ResearchDesk";
import ResearchView from "./ResearchReport";
import { reported, sameTicker } from "./research";
import { byUrgency, conflicts, displayState, emptyDraft } from "./state";

/** 이 기기에만 있는 글도 목록에 넣는다. */
function withLocal(proposals: Proposal[]): Proposal[] {
  const known = new Set(proposals.map((p) => p.id));
  const only = Object.entries(localDrafts()).filter(([id]) => !known.has(id)).map(([id, { draft }]): Proposal => ({
    id, side: draft.side, status: "draft", draft, ticker: null, company_name: null, amount_usd: null, max_price_usd: null, quantity: null,
    exit_condition_id: null, rule_version: null, submitted_at: null, ready_at: null, approved_at: null, expires_at: null,
    approval_answer: null, created_at: "", updated_at: "",
  }));
  return [...only, ...proposals];
}

function detail(p: Proposal, now: Date): string {
  const state = displayState(p, now);
  if (state === "숙성 중") return `${remaining(p.ready_at!, now)} 뒤 승인 가능`;
  if (state === "승인됨") return `${seoulTime(p.expires_at!)}까지`;
  return p.side === "buy" ? usd(p.amount_usd ?? p.draft.amount_usd) : `${p.quantity ?? p.draft.quantity ?? "—"}주`;
}

export default function ApprovalRoom(ctx: Ctx & { now: Date }) {
  const { data, now } = ctx;
  const [open, setOpen] = useState<{ id: string; fresh?: Draft }>();
  const [reading, setReading] = useState<string>();
  // 아래쪽 칸에서 열어도 새 화면은 처음부터 보인다
  useEffect(() => { if (window.scrollY) window.scrollTo(0, 0); }, [open?.id, reading]);
  const list = withLocal(data.proposals).sort(byUrgency(now));
  const close = () => setOpen(undefined);
  const write = (side: Side) => setOpen({ id: crypto.randomUUID(), fresh: emptyDraft(side) });

  /** 이미 쓰던 매수 결재서가 있으면 그것을 열고, 없으면 티커와 회사 이름만 옮긴다. */
  const writeFrom = (r: ResearchRequest) => {
    const local = localDrafts();
    const mine = list.find((x) => x.status === "draft" && x.side === "buy" && sameTicker((local[x.id]?.draft ?? x.draft).ticker, r.ticker));
    setReading(undefined);
    setOpen(mine ? { id: mine.id } : { id: crypto.randomUUID(), fresh: { ...emptyDraft("buy"), ticker: r.ticker, company_name: r.company_name } });
  };

  const p = open && list.find((x) => x.id === open.id);
  if (open && (open.fresh || p?.status === "draft")) {
    const local = localDrafts()[open.id];
    const server = data.proposals.find((x) => x.id === open.id);
    if (!open.fresh && local && server && conflicts(local, server)) {
      const choose = (keep: "local" | "server") => {
        if (keep === "local") keepLocal(open.id, local.draft, server.updated_at); else dropLocal(open.id);
        setOpen({ id: open.id });
      };
      return (
        <Win title="🖋️ 어느 글로 이어 쓸까요?">
          <p className="note warn">다른 기기에서 저장한 글이 더 새롭습니다. 고르지 않은 글은 사라집니다.</p>
          <div className="page-grid">
            {([["server", "서버의 글", server.draft, `${seoulTime(server.updated_at)}에 저장`], ["local", "이 기기의 글", local.draft, "서버에 저장하지 못한 글"]] as const).map(([key, name, draft, when]) => (
              <section key={key} className="row-card" aria-label={name}>
                <h3 className="form-title">{name}: {draft.ticker || "종목 미정"}</h3>
                <p className="note">{when}</p>
                <button className="btn" onClick={() => choose(key)}>{name}로 이어 쓰기</button>
                <Memo draft={{ ...emptyDraft(draft.side), ...draft, memo: { ...emptyDraft(draft.side).memo, ...draft.memo } }} />
              </section>
            ))}
          </div>
        </Win>
      );
    }
    const initial = open.fresh ?? local?.draft ?? { ...emptyDraft(p!.side), ...p!.draft, memo: { ...emptyDraft(p!.side).memo, ...p!.draft.memo } };
    if (initial.memo.exit_conditions && !initial.memo.exit_conditions.length) initial.memo.exit_conditions = [{ id: "c1", text: "" }];
    return <Editor key={open.id} {...ctx} id={open.id} initial={initial} base={open.fresh ? null : local ? local.base : server?.updated_at ?? null} onClose={close} />;
  }
  if (p) return <ProposalView key={p.id} {...ctx} p={p} onClose={close} onEdit={() => setOpen({ id: p.id })} />;

  const report = reported(data).find((r) => r.id === reading);
  if (report) return <ResearchView request={report} now={now} onClose={() => setReading(undefined)} onWrite={() => writeFrom(report)} />;

  return (
    <div className="stack">
      <Win title="🖋️ 결재실">
        <div className="section-heading"><h2>결재함</h2></div>
        <div className="btn-row">
          <button className="btn btn-primary" onClick={() => write("buy")}>매수 결재서 쓰기</button>
          <button className="btn btn-ghost" disabled={!data.status.positions.length} onClick={() => write("sell")}>매도 결재서 쓰기</button>
        </div>
        {list.length ? (
          <ul className="card-list" aria-label="결재 목록">
            {list.map((x) => {
              const state = displayState(x, now);
              return (
                <li key={x.id}>
                  <button onClick={() => setOpen({ id: x.id })}>
                    <span className={`mini-badge ${state === "승인 가능" ? "yellow" : state === "승인됨" ? "mint" : state === "숙성 중" ? "lav" : ""}`}>{state}</span>
                    <b>{x.ticker ?? (x.draft.ticker || "종목 미정")} {x.side === "buy" ? "매수" : "매도"}</b>
                    <small>{detail(x, now)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="lead">대기 중인 결재가 없습니다. 아무것도 사지 않는 달이 정상입니다.</p>}
      </Win>
      <ResearchDesk {...ctx} onRead={setReading} />
    </div>
  );
}
