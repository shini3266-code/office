import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { DEPARTMENTS } from "../../company.config";
import { drawdown, usd } from "../data/format";
import type { CompanyData } from "../data/types";
import OfficeWorld from "../game/OfficeWorld";
import type { Agent, Company, Snapshot } from "../game/sim";
import { DEPT_LEAD } from "../game/staff";
import { displayState } from "../pages/approvals/state";
import { Win } from "../ui";
import GrowthCard from "./GrowthCard";
import { answer, briefing, celebrations, meetingLines, officeEvents, roomLights } from "./briefing";

const QUICK = ["현황 보고", "승인 대기", "현금", "사고 기록", "회의 소집"];

export default function Office({ engine, data, now }: { engine: Company; data: CompanyData; now: Date }) {
  const [snap, setSnap] = useState<Snapshot>(() => engine.snapshot());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      engine.tick(dt);
      acc += dt;
      if (acc >= 0.18) {
        acc = 0;
        setSnap(engine.snapshot());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  const { rooms, building, garden } = data.growth.status;
  useEffect(() => {
    engine.hire(rooms);
    celebrations(data, now).forEach((c) => engine.celebrate(c.key, c.text));
    officeEvents(data, now).forEach((e) => engine.announce(e));
  }, [engine, data, now, rooms]);

  const ask = (question: string) => {
    const text = question.trim();
    if (!text) return;
    if (/회의|소집|모여/.test(text)) {
      engine.talk(text, "secretary", "팀장들을 회의실로 모으겠습니다. 한 줄씩 보고드릴게요.");
      engine.convene(meetingLines(data, now));
      return;
    }
    if (/집중 해제|휴식|쉬어/.test(text) || /집중|자리로/.test(text)) {
      const on = !/집중 해제|휴식|쉬어/.test(text);
      engine.setFocusMode(on);
      engine.talk(text, "secretary", on ? "모두 자리에서 조용히 일하겠습니다." : "네, 잠깐 숨 돌리겠습니다.");
      return;
    }
    const reply = answer(text, data, now);
    engine.talk(text, reply.deptId, reply.text);
  };

  const lights = useMemo(() => roomLights(data, now), [data, now]);
  const s = data.status;
  const ready = data.proposals.filter((p) => displayState(p, now) === "승인 가능").length;
  const cashPct = Number(s.equity) > 0 ? ((Number(s.cash) * 100) / Number(s.equity)).toFixed(1) : "—";
  const selected = selectedId ? engine.agentById.get(selectedId) ?? null : null;

  return (
    <>
      <section className="office-stats" aria-label="회사 현황">
        <a className="metric yellow" href="#capital"><span>순자산</span><strong>{usd(s.equity)}</strong></a>
        <a className="metric mint" href="#capital"><span>현금 비중</span><strong>{cashPct}%</strong></a>
        <a className="metric white" href="#capital"><span>최고점 대비</span><strong>{drawdown(s.drawdown_pct)}</strong></a>
        <a className="metric pink" href="#approvals"><span>승인 가능한 결재</span><strong>{ready}건</strong></a>
      </section>
      <GrowthCard data={data} now={now} />
      <section className="live-grid">
        <div className="stack office-main">
          <OfficeWorld engine={engine} snap={snap} lights={lights} building={building} garden={garden} openRooms={rooms} selectedId={selectedId} follow={follow} onSelect={(a) => setSelectedId(a.id)} />
          <div className="btn-row office-tools">
            <span className="mini-badge lav">서울 {snap.clock}</span>
            <button className="btn btn-ghost" onClick={() => { engine.togglePause(); setSnap(engine.snapshot()); }}>{snap.paused ? "▶ 움직이기" : "⏸ 멈추기"}</button>
            <button className="btn btn-ghost" aria-pressed={follow} onClick={() => setFollow(!follow)}>🎥 자동 추적 {follow ? "켜짐" : "꺼짐"}</button>
          </div>
        </div>
        <aside className="live-rail">
          <Win title="📋 비서실 브리핑"><ul className="brief-list">{briefing(data, now).map((line) => <li key={line}>{line}</li>)}</ul></Win>
          <Console snap={snap} onAsk={ask} />
          <Win title="📡 사무실 소식">
            {snap.log.length ? (
              <ul className="feed-list">{snap.log.map((e) => <li key={e.id} className={e.tone}><b>{e.time}</b><i>{e.icon}</i><span>{e.text}</span></li>)}</ul>
            ) : <p className="note">아직 새 소식이 없습니다.</p>}
          </Win>
        </aside>
      </section>
      {selected ? <Profile agent={selected} onClose={() => setSelectedId(null)} onAsk={(q) => { setSelectedId(null); ask(q); }} /> : null}
    </>
  );
}

function Console({ snap, onAsk }: { snap: Snapshot; onAsk: (question: string) => void }) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const lastId = snap.chat.at(-1)?.id;
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  return (
    <Win title="🎤 대표 지시창" className="console-card">
      <div className="console-log" ref={logRef} aria-live="polite">
        {snap.chat.length ? snap.chat.map((m) => (
          <div key={m.id} className={`console-line ${m.from}`}><b>{m.name}</b><p>{m.text}</p><small>{m.time}</small></div>
        )) : <p className="note">궁금한 것을 물어보세요. 직원들은 기록에 있는 것만 답합니다.</p>}
      </div>
      <div className="console-quick">{QUICK.map((q) => <button key={q} onClick={() => onAsk(q)}>{q}</button>)}</div>
      <form className="console-input" onSubmit={(e) => { e.preventDefault(); onAsk(draft); setDraft(""); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="예: AAPL 비중" aria-label="대표 지시 입력" />
        <button type="submit">묻기</button>
      </form>
    </Win>
  );
}

function Profile({ agent, onClose, onAsk }: { agent: Agent; onClose: () => void; onAsk: (question: string) => void }) {
  const room = DEPARTMENTS.find((d) => d.id === agent.deptId);
  const lead = DEPT_LEAD[agent.deptId];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const colors = { "--pixel-hair": agent.hair, "--pixel-shirt": agent.shirt, "--pixel-accent": agent.accent } as CSSProperties;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="win team-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${agent.name} 소개`}>
        <div className="win-bar"><span>👤 사원증</span><button className="window-close" onClick={onClose} aria-label="닫기" autoFocus>✕</button></div>
        <div className="win-body employee-profile">
          <div className="profile-top">
            <span className="pixel-employee" style={colors} aria-hidden="true">
              <i className="pixel-shadow" /><i className="pixel-legs" /><i className="pixel-body" /><i className="pixel-arm left" /><i className="pixel-arm right" />
              <i className="pixel-face"><b className="pixel-eyes" /></i><i className="pixel-hair" /><i className="pixel-headset" />
            </span>
            <div><h2>{agent.name}</h2><p>{room ? `${room.name} · ` : ""}{agent.role}</p></div>
          </div>
          {room ? <p className="lead">{room.task}.</p> : null}
          <div className="report-box"><span className="tiny-label">한마디</span><strong>{agent.thoughts[0]}</strong></div>
          {room && lead ? <button className="btn btn-primary wide" onClick={() => onAsk(`${room.name} 보고해 주세요`)}>{room.name} 보고 듣기</button> : null}
        </div>
      </section>
    </div>
  );
}
