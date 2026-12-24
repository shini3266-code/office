// 라이브 오피스 엔진
// 직원 상태머신 + A* 이동. 무엇을 말할지는 src/office/briefing.ts 가 실제 기록에서 만들어 넘겨준다.
// 이 파일은 표현만 맡는다. 없는 일을 지어내지 않는다.

import { findPath } from "./pathfinding";
import { UNLOCKABLE } from "../../company.config";
import { CEO, DEPT_LEAD, STAFF, type StaffSeed } from "./staff";
import { CEO_REPORT_SPOT, CEO_SEAT, COLS, DEPT_ROOMS, LOUNGE_ROOM, MEETING_SEATS, PARTY_SPOTS, roomOf, type Pt } from "./world";

export type AgentStatus = "근무 중" | "이동 중" | "회의 중" | "보고 중" | "휴식";
export type Anim = "idle" | "walk" | "type" | "talk" | "sit";
export type Facing = "up" | "down" | "left" | "right";
/** 실제 기록에서 나온 소식 한 건. key가 같으면 한 번만 보고한다. */
export type OfficeEvent = { key: string; deptId: string; text: string };

const WALK_SPEED = 3.6; // tiles / sec
const SPEED = 2;

type Action =
  | { k: "walk"; to: Pt }
  | { k: "say"; text: string; dur: number; kind: "talk" | "think" }
  | { k: "wait"; dur: number }
  | { k: "face"; dir: Facing }
  | { k: "anim"; a: Anim }
  | { k: "status"; s: AgentStatus };

export type Agent = {
  id: string;
  name: string;
  role: string;
  deptId: string;
  rank: StaffSeed["rank"];
  hair: string;
  shirt: string;
  accent: string;
  skin: string;
  thoughts: string[];

  x: number;
  y: number;
  facing: Facing;
  anim: Anim;
  status: AgentStatus;
  home: Pt;

  path: Pt[];
  pathIdx: number;
  queue: Action[];
  current: Action | null;
  timer: number;
  speech: string | null;
  speechKind: "talk" | "think";
  speechFor: number;
  idleFor: number;
  /** 렌더링에서 겹침을 줄이는 미세 오프셋 */
  jitter: number;
};

export type LogEntry = { id: number; time: string; icon: string; text: string; tone: string };
export type ChatEntry = { id: number; time: string; from: "ceo" | "staff"; name: string; text: string };

/** 숫자는 그만큼 기다리고, 함수는 참이 될 때까지 기다린다. */
type Scene = Generator<number | (() => boolean), void, void>;

export type Snapshot = {
  clock: string;
  paused: boolean;
  log: LogEntry[];
  meetingTitle: string | null;
  chat: ChatEntry[];
  focusMode: boolean;
  spotlight: string | null;
  reporting: string | null;
  /** 축하하는 동안 그 이유 */
  celebrating: string | null;
};

function rand<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class Company {
  agents: Agent[] = [];
  agentById = new Map<string, Agent>();
  paused = false;
  focusMode = false;
  private log: LogEntry[] = [];
  private chat: ChatEntry[] = [];
  private seq = 0;
  private meetingTitle: string | null = null;
  private reporting: string | null = null;
  private celebrating: string | null = null;
  private spotlight: string | null = null;
  private spotlightUntil = 0;
  private elapsed = 0;
  private announced = new Set<string>();
  /** 대표실 자리와 회의실이 하나라서 장면은 차례로 하나씩 돌린다. */
  private scenes: Scene[] = [];
  private wait = 0;
  private until: (() => boolean) | null = null;
  private occupancy = new Set<number>();
  private seatBook = new Map<string, Pt>();
  /** 장면에 참여 중인 직원. 커피나 잡담이 끼어들지 못하게 잠근다. */
  private locked = new Set<string>();

  constructor() {
    for (const room of DEPT_ROOMS) if (!UNLOCKABLE.includes(room.id)) this.fill(room.id);
    this.spawn(CEO, CEO_SEAT, "down");
  }

  private fill(deptId: string) {
    const { desks } = roomOf(deptId);
    STAFF.filter((s) => s.deptId === deptId).forEach((seed, i) => this.spawn(seed, desks[i % desks.length].seat, "up"));
  }

  private spawn(seed: StaffSeed, home: Pt, facing: Facing) {
    const agent: Agent = {
      ...seed, x: home.x, y: home.y, facing, anim: "sit", status: "근무 중", home,
      path: [], pathIdx: 0, queue: [], current: null, timer: 0,
      speech: null, speechKind: "talk", speechFor: 0, idleFor: Math.random() * 8, jitter: (Math.random() - 0.5) * 0.28,
    };
    this.agents = [...this.agents, agent]; // 새 목록이어야 화면이 새 직원을 그린다
    this.agentById.set(agent.id, agent);
  }

  // ── 바깥에서 부르는 것 ───────────────────────────────────
  /** 연 방에 직원을 들인다. 이미 있으면 아무 일도 없다. */
  hire(rooms: string[]) {
    for (const id of rooms) if (!this.agentById.has(DEPT_LEAD[id].id)) this.fill(id);
  }

  /** 팀장들이 대표실에 모여 축하한다. 무엇을 축하할지는 briefing.ts가 정한다. */
  celebrate(key: string, text: string) {
    if (this.announced.has(key)) return;
    this.announced.add(key);
    this.scenes.push(this.partyScene(text));
  }

  /** 담당 팀장이 대표실로 와서 보고한다. */
  announce(event: OfficeEvent) {
    if (this.announced.has(event.key)) return;
    this.announced.add(event.key);
    this.scenes.push(this.reportScene(event));
  }

  /** 대표의 질문과 담당자의 답을 지시창에 남긴다. */
  talk(question: string, deptId: string, text: string) {
    this.pushChat("ceo", CEO.name, question);
    this.pushChat("staff", this.speaker(deptId), text);
    const lead = this.lead(deptId);
    if (!this.locked.has(lead.id)) this.say(lead, "네, 대표님! 답변드렸습니다.", 3);
    this.lookAt(deptId, 6);
  }

  /** 팀장들이 회의실에 모여 넘겨받은 말을 한 줄씩 한다. */
  convene(lines: [deptId: string, text: string][]) {
    this.scenes.push(this.meetingScene(lines.slice(0, MEETING_SEATS.length)));
  }

  setFocusMode(on: boolean) {
    this.focusMode = on;
    if (!on) return;
    for (const agent of this.agents) {
      if (agent.rank === "ceo" || this.locked.has(agent.id) || !this.away(agent)) continue;
      agent.queue.length = 0;
      agent.current = null;
      this.sitAtDesk(agent);
    }
  }

  togglePause() {
    this.paused = !this.paused;
  }

  // ── 장면 ────────────────────────────────────────────────
  private lead(deptId: string) {
    return this.agentById.get(DEPT_LEAD[deptId].id)!;
  }

  private speaker(deptId: string) {
    return `${this.lead(deptId).name} · ${roomOf(deptId).name}`;
  }

  private *reportScene({ deptId, text }: OfficeEvent): Scene {
    const lead = this.lead(deptId);
    this.lock([lead]);
    this.reporting = deptId;
    this.stand(lead);
    this.say(lead, "대표님께 보고하러 갑니다.", 2.4);
    this.goto(lead, CEO_REPORT_SPOT, "보고 중");
    this.enqueue(lead, { k: "face", dir: "up" });
    yield this.allFree([lead]);

    lead.anim = "talk";
    this.say(lead, text, 5);
    this.pushChat("staff", this.speaker(deptId), text);
    this.pushLog("📋", `${roomOf(deptId).name} 보고: ${text}`, "mint");
    yield 5.2;

    this.reporting = null;
    this.stand(lead);
    this.sitAtDesk(lead);
    yield this.allFree([lead]);
    this.unlock([lead]);
  }

  private *partyScene(text: string): Scene {
    const crew = this.agents.filter((a) => a.rank === "lead").slice(0, PARTY_SPOTS.length);
    const host = this.lead("secretary");
    this.lock(crew);
    this.celebrating = text;
    this.pushLog("🎉", text, "yellow");
    crew.forEach((agent, i) => {
      this.stand(agent);
      this.goto(agent, PARTY_SPOTS[i]);
      this.enqueue(agent, { k: "face", dir: "up" });
    });
    yield this.allFree(crew);
    for (const agent of crew) {
      agent.anim = "talk";
      this.say(agent, agent === host ? text : "축하드려요!", 5);
    }
    yield 5.2;
    this.celebrating = null;
    for (const agent of crew) {
      this.stand(agent);
      this.sitAtDesk(agent);
    }
    yield this.allFree(crew);
    this.unlock(crew);
  }

  private *meetingScene(lines: [string, string][]): Scene {
    const crew = lines.map(([deptId]) => this.lead(deptId));
    this.meetingTitle = "한 줄 보고";
    this.pushLog("💬", `회의 소집 (${crew.length}명)`, "lav");
    this.lock(crew);
    crew.forEach((agent, i) => {
      this.stand(agent);
      agent.speech = null;
      const seat = this.bookSeat(agent, i);
      this.goto(agent, seat);
      this.enqueue(agent, { k: "face", dir: seat.y < 7 ? "down" : "up" }, { k: "anim", a: "sit" }, { k: "status", s: "회의 중" });
    });
    yield this.allFree(crew);
    for (const [deptId, text] of lines) {
      const speaker = this.lead(deptId);
      speaker.anim = "talk";
      this.say(speaker, text, 4);
      this.pushLog("🗣️", `${speaker.name}: ${text}`, "lav");
      yield 3.4;
      speaker.anim = "sit";
    }
    yield 1;
    for (const agent of crew) {
      this.seatBook.delete(agent.id);
      this.stand(agent);
      this.sitAtDesk(agent);
    }
    this.meetingTitle = null;
    yield this.allFree(crew);
    this.unlock(crew);
  }

  // ── 기록 ────────────────────────────────────────────────
  private pushLog(icon: string, text: string, tone: string) {
    this.log.unshift({ id: this.seq++, time: this.clockText(), icon, text, tone });
    if (this.log.length > 40) this.log.pop();
  }

  private pushChat(from: "ceo" | "staff", name: string, text: string) {
    this.chat.push({ id: this.seq++, time: this.clockText(), from, name, text });
    if (this.chat.length > 40) this.chat.shift();
  }

  /** 실제 한국 시각 */
  private clockText() {
    const now = new Date();
    const total = (now.getUTCHours() * 60 + now.getUTCMinutes() + 9 * 60) % (24 * 60);
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  private lookAt(roomId: string, seconds: number) {
    this.spotlight = roomId;
    this.spotlightUntil = this.elapsed + seconds;
  }

  // ── 액션 큐 ──────────────────────────────────────────────
  private enqueue(agent: Agent, ...actions: Action[]) {
    agent.queue.push(...actions);
  }

  private goto(agent: Agent, to: Pt, status: AgentStatus = "이동 중") {
    this.enqueue(agent, { k: "status", s: status }, { k: "walk", to });
  }

  private sitAtDesk(agent: Agent) {
    this.enqueue(
      agent,
      { k: "walk", to: agent.home },
      { k: "face", dir: "up" },
      { k: "anim", a: "sit" },
      { k: "status", s: "근무 중" },
    );
  }

  say(agent: Agent, text: string, dur = 2.6, kind: "talk" | "think" = "talk") {
    agent.speech = text;
    agent.speechKind = kind;
    agent.speechFor = dur;
  }

  /** 장면 시작: 진행 중이던 자율 행동을 끊고 잠근다 */
  private lock(agents: Agent[]) {
    for (const agent of agents) {
      this.locked.add(agent.id);
      agent.queue.length = 0;
      agent.current = null;
      agent.path = [];
      agent.pathIdx = 0;
    }
  }

  private unlock(agents: Agent[]) {
    for (const agent of agents) this.locked.delete(agent.id);
  }

  private busy(agent: Agent) {
    return agent.queue.length > 0 || agent.current !== null;
  }

  private away(agent: Agent) {
    return Math.hypot(agent.x - agent.home.x, agent.y - agent.home.y) > 0.2;
  }

  private allFree(agents: Agent[]) {
    return () => agents.every((a) => !this.busy(a));
  }

  private stand(agent: Agent) {
    agent.anim = "idle";
  }

  /** 테이블을 사이에 두고 마주보도록 위·아래 줄을 번갈아 배정한다 */
  private bookSeat(agent: Agent, preferred: number): Pt {
    const zigzag = [0, 4, 1, 5, 2, 6, 3, 7];
    const taken = new Set([...this.seatBook.values()].map((p) => `${p.x},${p.y}`));
    const order = [zigzag[preferred % zigzag.length], ...zigzag];
    for (const i of order) {
      const seat = MEETING_SEATS[i % MEETING_SEATS.length];
      if (!taken.has(`${seat.x},${seat.y}`)) {
        this.seatBook.set(agent.id, seat);
        return seat;
      }
    }
    return MEETING_SEATS[0];
  }

  // ── 틱 ──────────────────────────────────────────────────
  tick(rawDt: number) {
    if (this.paused) return;
    const dt = Math.min(rawDt, 0.05) * SPEED;
    this.occupancy.clear();
    for (const agent of this.agents) this.occupancy.add(Math.round(agent.y) * COLS + Math.round(agent.x));
    for (const agent of this.agents) this.stepAgent(agent, dt);
    this.stepScene(dt);
    this.elapsed += dt;
    if (this.spotlight && this.elapsed > this.spotlightUntil) this.spotlight = null;
  }

  private stepScene(dt: number) {
    const scene = this.scenes[0];
    if (!scene) return;
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    if (this.until && !this.until()) return;
    this.until = null;
    const { done, value } = scene.next();
    if (done) this.scenes.shift();
    else if (typeof value === "number") this.wait = value;
    else this.until = value as () => boolean;
  }

  private stepAgent(agent: Agent, dt: number) {
    if (agent.speechFor > 0) {
      agent.speechFor -= dt;
      if (agent.speechFor <= 0) agent.speech = null;
    }

    if (!agent.current) {
      const next = agent.queue.shift();
      if (next) {
        agent.current = next;
        agent.timer = 0;
        this.beginAction(agent, next);
      } else {
        this.idleBrain(agent, dt);
        return;
      }
    }

    const action = agent.current;
    if (!action) return;
    agent.timer += dt;

    switch (action.k) {
      case "walk": {
        this.stepWalk(agent, dt);
        if (agent.pathIdx >= agent.path.length) {
          agent.path = [];
          agent.anim = "idle";
          agent.current = null;
        }
        break;
      }
      case "wait":
      case "say": {
        if (agent.timer >= action.dur) agent.current = null;
        break;
      }
      default:
        agent.current = null;
    }
  }

  private beginAction(agent: Agent, action: Action) {
    switch (action.k) {
      case "walk": {
        const path = findPath(
          { x: Math.round(agent.x), y: Math.round(agent.y) },
          action.to,
          this.occupancy,
        );
        agent.path = path;
        agent.pathIdx = 0;
        agent.anim = path.length ? "walk" : "idle";
        if (agent.status === "근무 중") agent.status = "이동 중";
        break;
      }
      case "say":
        this.say(agent, action.text, action.dur, action.kind);
        break;
      case "face":
        agent.facing = action.dir;
        agent.current = null;
        break;
      case "anim":
        agent.anim = action.a;
        agent.current = null;
        break;
      case "status":
        agent.status = action.s;
        agent.current = null;
        break;
      default:
        break;
    }
  }

  private stepWalk(agent: Agent, dt: number) {
    if (agent.pathIdx >= agent.path.length) return;
    const node = agent.path[agent.pathIdx];
    const dx = node.x - agent.x;
    const dy = node.y - agent.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 0.06) {
      agent.x = node.x;
      agent.y = node.y;
      agent.pathIdx += 1;
      return;
    }

    if (Math.abs(dx) > Math.abs(dy)) agent.facing = dx > 0 ? "right" : "left";
    else agent.facing = dy > 0 ? "down" : "up";

    const step = WALK_SPEED * dt;
    agent.x += (dx / dist) * Math.min(step, dist);
    agent.y += (dy / dist) * Math.min(step, dist);
    agent.anim = "walk";
  }

  /** 할 일이 없을 때의 자율 행동: 혼잣말, 커피, 잡담 */
  private idleBrain(agent: Agent, dt: number) {
    if (agent.rank === "ceo" || this.locked.has(agent.id)) return;
    agent.idleFor -= dt;
    if (agent.idleFor > 0) return;
    agent.idleFor = 7 + Math.random() * 14;
    const roll = Math.random();

    if (roll < 0.6 || this.focusMode) {
      this.say(agent, rand(agent.thoughts), 3.4, "think");
      return;
    }
    if (roll < 0.8) {
      this.stand(agent);
      this.enqueue(
        agent,
        { k: "status", s: "휴식" },
        { k: "walk", to: rand(LOUNGE_ROOM.loiter) },
        { k: "say", text: rand(["잠깐 커피 ☕", "머리 좀 식히고요", "서두를 일은 없어요"]), dur: 2.6, kind: "talk" },
        { k: "wait", dur: 3 + Math.random() * 4 },
      );
      this.sitAtDesk(agent);
      return;
    }
    const mate = this.agents.find((a) => a.deptId === agent.deptId && a.id !== agent.id && !this.busy(a) && !this.locked.has(a.id));
    if (!mate) return;
    this.say(agent, rand(["오늘은 조용하네요", "안 사는 것도 일이죠", "원칙부터 다시 볼까요?"]), 3);
    this.say(mate, rand(["그게 정상이에요", "좋아요", "급할수록 천천히요"]), 3);
    for (const a of [agent, mate]) {
      a.anim = "talk";
      this.enqueue(a, { k: "wait", dur: 2.6 }, { k: "anim", a: "sit" });
    }
  }

  snapshot(): Snapshot {
    return {
      clock: this.clockText(), paused: this.paused, log: [...this.log], meetingTitle: this.meetingTitle,
      chat: [...this.chat], focusMode: this.focusMode, spotlight: this.spotlight, reporting: this.reporting, celebrating: this.celebrating,
    };
  }
}
