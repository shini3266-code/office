
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Garden as GardenData } from "../data/types";
import type { Light } from "../office/briefing";
import Garden from "./Garden";
import type { Agent, Company, Snapshot } from "./sim";
import {
  CEO_ROOM,
  MEETING_ROOM,
  PROPS,
  ROOMS,
  TILE,
  WORLD_H,
  WORLD_W,
  roomOf,
} from "./world";

const LIGHT_CLASS: Record<Light, string> = { "할 일": "approval", "평온": "done", "공실": "vacant" };

type Props = {
  engine: Company;
  snap: Snapshot;
  lights: Record<string, Light>;
  /** 0 원룸 ~ 3 사옥. 바닥과 복도 장식만 바뀌고 방 배치는 그대로다. */
  building: number;
  garden: GardenData;
  openRooms: string[];
  selectedId: string | null;
  follow: boolean;
  onSelect: (agent: Agent) => void;
};

/** 건물이 커질 때마다 카펫을 하나씩 까는 복도 */
const HALLS = [14.5, 28.5, 42.5];

type Cam = { x: number; y: number; scale: number };

/** 직원 레이어는 한 번만 렌더하고 이후에는 rAF에서 DOM을 직접 갱신한다 */
const AgentLayer = memo(function AgentLayer({
  agents,
  register,
  onPick,
}: {
  agents: Agent[];
  register: (id: string, el: HTMLDivElement | null) => void;
  onPick: (agent: Agent) => void;
}) {
  return (
    <>
      {agents.map((agent) => (
        <div
          key={agent.id}
          ref={(el) => register(agent.id, el)}
          onPointerUp={() => onPick(agent)}
          style={
            {
              "--hair": agent.hair,
              "--shirt": agent.shirt,
              "--accent": agent.accent,
              "--skin": agent.skin,
            } as React.CSSProperties
          }
        >
          <span className="ag-bubble" />
          <span className="ag-body">
            <i className="p-shadow" />
            <i className="p-leg l" />
            <i className="p-leg r" />
            <i className="p-torso" />
            <i className="p-arm l" />
            <i className="p-arm r" />
            <i className="p-head">
              <b className="p-eye l" />
              <b className="p-eye r" />
            </i>
            <i className="p-hair" />
          </span>
          <span className="ag-tag">
            {agent.name}
            {agent.rank === "lead" ? <em>팀장</em> : null}
            {agent.rank === "ceo" ? <em>대표</em> : null}
          </span>
        </div>
      ))}
    </>
  );
});

const PropLayer = memo(function PropLayer() {
  return (
    <>
      {PROPS.map((prop, i) => (
        <div
          key={i}
          className={`pr pr-${prop.kind}`}
          style={{
            left: prop.x * TILE,
            top: prop.y * TILE,
            width: prop.w * TILE,
            height: prop.h * TILE,
          }}
        >
          {prop.kind === "desk" ? <i className="pr-monitor" /> : null}
          {prop.label ? <span>{prop.label}</span> : null}
        </div>
      ))}
      <div
        className="entrance-mat"
        style={{ left: 34 * TILE, top: 55 * TILE, width: 5 * TILE, height: 2 * TILE }}
      >
        ENTRANCE
      </div>
    </>
  );
});

export default function OfficeWorld({ engine, snap, lights, building, garden, openRooms, selectedId, follow, onSelect }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const agentRefs = useRef(new Map<string, HTMLDivElement>());
  const camRef = useRef<Cam>({ x: WORLD_W / 2, y: WORLD_H / 2, scale: 0.5 });
  const targetRef = useRef<Cam>({ x: WORLD_W / 2, y: WORLD_H / 2, scale: 0.5 });
  const selectedRef = useRef<string | null>(selectedId);
  const dragRef = useRef({ on: false, px: 0, py: 0, moved: false });
  const [zoom, setZoom] = useState<"fit" | "close">("fit");

  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);

  const hotRoom = useMemo(() => {
    if (snap.celebrating) return CEO_ROOM.id;
    if (snap.spotlight) return snap.spotlight; // 대표 지시로 질문을 받은 방 우선
    if (snap.meetingTitle) return MEETING_ROOM.id;
    if (snap.reporting) return CEO_ROOM.id; // 팀장이 대표실로 보고하러 오는 중
    return null;
  }, [snap.celebrating, snap.spotlight, snap.meetingTitle, snap.reporting]);

  /** 카메라가 비출 지점 — 지목된 방 > 회의실 > 대표실(보고) */
  const focus = useMemo(() => {
    if (hotRoom) {
      const room = roomOf(hotRoom);
      return { x: (room.x + room.w / 2) * TILE, y: (room.y + room.h / 2) * TILE };
    }
    return null;
  }, [hotRoom]);

  const register = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) agentRefs.current.set(id, el);
    else agentRefs.current.delete(id);
  }, []);

  const onPick = useCallback(
    (agent: Agent) => {
      if (!dragRef.current.moved) onSelect(agent);
    },
    [onSelect],
  );

  // 카메라 목표
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const compute = () => {
      const rect = viewport.getBoundingClientRect();
      const fit = Math.min(rect.width / WORLD_W, rect.height / WORLD_H);
      if (zoom === "fit") {
        targetRef.current = { x: WORLD_W / 2, y: WORLD_H / 2, scale: fit };
        return;
      }
      const scale = Math.max(fit * 1.9, 0.95);
      targetRef.current = follow && focus ? { ...focus, scale } : { ...targetRef.current, scale };
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [zoom, follow, focus]);

  // 페인트 루프
  useEffect(() => {
    let raf = 0;
    const paint = () => {
      const viewport = viewportRef.current;
      const stage = stageRef.current;
      if (viewport && stage) {
        const cam = camRef.current;
        const target = targetRef.current;
        cam.x += (target.x - cam.x) * 0.07;
        cam.y += (target.y - cam.y) * 0.07;
        cam.scale += (target.scale - cam.scale) * 0.08;

        const rect = viewport.getBoundingClientRect();
        const ox = rect.width / 2 - cam.x * cam.scale;
        const oy = rect.height / 2 - cam.y * cam.scale;
        stage.style.transform = `translate3d(${ox}px, ${oy}px, 0) scale(${cam.scale})`;
        if (stage.classList.contains("compact") !== cam.scale < 0.62) {
          stage.classList.toggle("compact", cam.scale < 0.62);
        }

        const picked = selectedRef.current;
        for (const agent of engine.agents) {
          const el = agentRefs.current.get(agent.id);
          if (!el) continue;

          el.style.transform = `translate3d(${(agent.x + 0.5 + agent.jitter) * TILE}px, ${
            (agent.y + 0.9) * TILE
          }px, 0)`;
          el.style.zIndex = String(200 + Math.round(agent.y));

          const cls =
            `ag f-${agent.facing} a-${agent.anim} r-${agent.rank}` +
            (agent.id === picked ? " selected" : "");
          if (el.className !== cls) el.className = cls;

          const bubble = el.firstElementChild as HTMLElement;
          const text = agent.speech ?? "";
          if (bubble.dataset.text !== text) {
            bubble.dataset.text = text;
            bubble.textContent = text;
            bubble.className = `ag-bubble ${agent.speechKind}${text ? " on" : ""}`;
          }
        }
      }
      raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  // 포인터 캡처는 쓰지 않는다 — 캡처하면 HUD 버튼·직원 클릭이 뷰포트에 먹혀버린다
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(".world-hud")) return;
    dragRef.current = { on: true, px: e.clientX, py: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.on) return;
    const dx = e.clientX - drag.px;
    const dy = e.clientY - drag.py;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    drag.px = e.clientX;
    drag.py = e.clientY;
    const scale = camRef.current.scale || 1;
    targetRef.current = {
      ...targetRef.current,
      x: clamp(targetRef.current.x - dx / scale, 0, WORLD_W),
      y: clamp(targetRef.current.y - dy / scale, 0, WORLD_H),
    };
  };
  const onPointerUp = () => {
    dragRef.current.on = false;
    window.setTimeout(() => {
      dragRef.current.moved = false;
    }, 0);
  };

  return (
    <div className="world-frame">
      <div
        className="world-viewport"
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <div className="world-stage" ref={stageRef} style={{ width: WORLD_W, height: WORLD_H }}>
          <div className={`world-floor floor-${building}`} />
          {HALLS.slice(0, building).map((y) => (
            <div key={y} className="hall-rug" style={{ left: 3 * TILE, top: y * TILE, width: 68 * TILE, height: 2 * TILE }} />
          ))}

          {ROOMS.map((room) => {
            const status = lights[room.id];
            return (
              <div
                key={room.id}
                className={`rm rm-${room.kind} ${status ? LIGHT_CLASS[status] : ""} ${
                  hotRoom === room.id ? "hot" : ""
                }`}
                style={{
                  left: room.x * TILE,
                  top: room.y * TILE,
                  width: room.w * TILE,
                  height: room.h * TILE,
                }}
              >
                <span className="rm-head">
                  <b>
                    {status === "공실" ? "🔒" : room.icon} {room.name}
                  </b>
                  {status ? <i className={`rm-dot ${LIGHT_CLASS[status]}`} title={status} /> : null}
                </span>
                <span className="rm-code">{room.short}</span>
                {room.doors.map((door) => (
                  <span
                    key={`${door.x}-${door.y}`}
                    className="rm-door"
                    style={{ left: (door.x - room.x) * TILE, top: (door.y - room.y) * TILE }}
                  />
                ))}
              </div>
            );
          })}

          <PropLayer />
          {openRooms.includes("partner") ? <Garden garden={garden} /> : null}
          {snap.celebrating ? (
            <div className="confetti" aria-hidden="true" style={{ left: CEO_ROOM.x * TILE, top: CEO_ROOM.y * TILE, width: CEO_ROOM.w * TILE, height: CEO_ROOM.h * TILE }}>
              {Array.from({ length: 24 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 8) * 0.18}s` }} />)}
            </div>
          ) : null}
          <AgentLayer agents={engine.agents} register={register} onPick={onPick} />
        </div>

        <div className="world-hud">
          <button className={zoom === "fit" ? "on" : ""} onClick={() => setZoom("fit")}>
            🗺️ 전체 보기
          </button>
          <button className={zoom === "close" ? "on" : ""} onClick={() => setZoom("close")}>
            🔍 가까이
          </button>
        </div>
        <div className="world-hint">드래그로 둘러보기 · 직원 클릭하면 프로필</div>
      </div>
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
