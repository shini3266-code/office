import { beforeEach, expect, test, vi } from "vitest";
import { Company } from "../../src/game/sim";
import { CEO_REPORT_SPOT, CEO_ROOM, GRID } from "../../src/game/world";

const run = (c: Company, seconds: number, each: () => void = () => {}) => { for (let t = 0; t < seconds; t += 0.05) { c.tick(0.05); each(); } };
let c: Company;
beforeEach(() => { c = new Company(); });

test("공실이 있어도 10분 동안 멈추거나 오류가 나지 않는다", () => {
  run(c, 600);
  expect(c.agents.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y))).toBe(true);
});

test("팀장이 대표실로 걸어가 보고하고 자리로 돌아온다. 같은 일은 한 번만 보고한다", () => {
  const lead = c.agentById.get("strategy1-lead")!;
  const event = { key: "ready:1", deptId: "strategy1", text: "AAPL 매수 결재서가 승인 가능합니다." };
  c.setFocusMode(true);
  c.announce(event);
  c.announce(event);
  let arrived = false;
  let spoke = false;
  run(c, 60, () => {
    if (Math.hypot(lead.x - CEO_REPORT_SPOT.x, lead.y - CEO_REPORT_SPOT.y) < 1.5) { arrived = true; spoke ||= lead.speech === event.text; }
  });
  expect([arrived, spoke]).toEqual([true, true]);
  expect(Math.hypot(lead.x - lead.home.x, lead.y - lead.home.y)).toBeLessThan(1);
  expect(c.snapshot().chat.filter((m) => m.text === event.text)).toHaveLength(1);
});

test("여러 보고는 한 사람씩 차례로 한다", () => {
  c.announce({ key: "a", deptId: "strategy1", text: "하나" });
  c.announce({ key: "b", deptId: "review", text: "둘" });
  let together = 0;
  run(c, 90, () => { together = Math.max(together, c.agents.filter((a) => a.status === "보고 중").length); });
  expect(together).toBe(1);
  expect(c.snapshot().chat.map((m) => m.text)).toEqual(expect.arrayContaining(["하나", "둘"]));
});

test("회의는 넘겨받은 말만 하고 끝나면 모두 돌아간다", () => {
  c.convene([["strategy1", "승인 가능 1건"], ["finance", "현금 $9,000.00"]]);
  const said = new Set<string>();
  run(c, 90, () => c.agents.forEach((a) => a.status === "회의 중" && a.speech && said.add(a.speech)));
  expect(said).toEqual(new Set(["승인 가능 1건", "현금 $9,000.00"]));
  expect(c.snapshot().meetingTitle).toBeNull();
});

test("시계는 실제 한국 시각이다", () => {
  vi.useFakeTimers({ now: new Date("2026-12-24T15:07:00Z") });
  try { expect(new Company().snapshot().clock).toBe("00:07"); } finally { vi.useRealTimers(); }
});

test("닫힌 방에는 직원이 없고, 열면 한 번만 들어온다", () => {
  const crew = () => c.agents.filter((a) => a.deptId === "strategy2");
  const before = c.agents;
  expect(crew()).toHaveLength(0);
  c.hire(["strategy2"]);
  c.hire(["strategy2"]);
  expect(crew()).toHaveLength(1);
  expect(c.agents).not.toBe(before); // 화면이 새 직원을 그리려면 목록이 새것이어야 한다
  run(c, 120);
  expect(crew().every((a) => Number.isFinite(a.x))).toBe(true);
});

test("축하하면 팀장들이 대표실에 모였다가 돌아가고, 같은 일은 한 번만 축하한다", () => {
  c.hire(["brand", "strategy2", "reels", "carousel", "partner"]);
  c.setFocusMode(true);
  c.celebrate("promotion:1", "대표로 승진하셨습니다!");
  c.celebrate("promotion:1", "대표로 승진하셨습니다!");
  const leads = c.agents.filter((a) => a.rank === "lead");
  const inside = (a: { x: number; y: number }) => a.x > CEO_ROOM.x && a.x < CEO_ROOM.x + CEO_ROOM.w - 1 && a.y > CEO_ROOM.y && a.y < CEO_ROOM.y + CEO_ROOM.h - 1;
  let most = 0;
  let times = 0;
  let was = false;
  let spots: string[] = [];
  run(c, 120, () => {
    const on = c.snapshot().celebrating !== null;
    if (on) {
      const here = leads.filter(inside);
      if (here.length > most) { most = here.length; spots = here.map((a) => `${Math.round(a.x)},${Math.round(a.y)}`); }
    }
    if (on && !was) times += 1;
    was = on;
  });
  expect([leads.length, most, new Set(spots).size, times]).toEqual([12, 12, 12, 1]);
  expect(leads.every((a) => Math.hypot(a.x - a.home.x, a.y - a.home.y) < 1)).toBe(true);
});

test("길찾기 격자는 그대로다", () => {
  expect(GRID.reduce((sum, v) => sum + v, 0)).toBe(1242);
});
