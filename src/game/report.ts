// 라이브 오피스의 하루 결과 → 보고서로 변환한다 (껍데기 모드: 브라우저에 저장)
import type { Snapshot } from "./sim";
import { BLOCK_NEED, DEPT_BRIEF } from "./staff";
import { roomOf } from "./world";
import { COMPANY } from "../../company.config";

export type DayReport = {
  title: string;
  clock: string;
  phase: string;
  counts: { total: number; done: number; working: number; approval: number; blocked: number };
  highlights: string[];
  decisions: string[];
  risks: string[];
  next: string[];
  log: { time: string; text: string }[];
};

export type PublishResult = {
  notion: { ok: boolean; status: string; detail?: string; url?: string };
  discord: { ok: boolean; status: string; detail?: string };
  publishedAt: string;
};

export type IntegrationStatus = Record<
  string,
  { configured: boolean; label: string; need?: string }
>;

export function buildReport(snap: Snapshot): DayReport {
  const entries = Object.entries(snap.deptStatus);

  const highlights = entries
    .filter(([, status]) => status === "완료")
    .map(([dept]) => `${roomOf(dept).name} — ${DEPT_BRIEF[dept]?.report ?? "완료"}`);

  const risks = entries
    .filter(([, status]) => status === "연동 대기")
    .map(([dept]) => `${roomOf(dept).name} — ${BLOCK_NEED[dept] ?? "외부 연동"} 대기로 오늘 진행 불가`);

  const done = snap.orders.filter((o) => o.status === "완료");
  const open = snap.orders.filter((o) => o.status === "대기" || o.status === "진행 중" || o.status === "보고 중");
  const held = snap.orders.filter((o) => o.status === "보류");

  const decisions = done.length
    ? done.map((o) => `${roomOf(o.deptId).name} — “${o.text}” 완료 (${o.time} 지시 → ${o.doneTime} 보고)`)
    : ["아직 완료된 지시 없음"];

  const next = [
    ...open.map((o) => `${roomOf(o.deptId).name} — “${o.text}” (${o.status})`),
    ...held.map((o) => `${roomOf(o.deptId).name} — “${o.text}” (연동 대기로 보류)`),
  ];
  if (!next.length) next.push("남은 지시 없음 — 대표 지시 대기");

  return {
    title: `${snap.clock} ${COMPANY.reportName} 지시 처리 보고`,
    clock: snap.clock,
    phase: snap.phase,
    counts: {
      total: entries.length,
      done: snap.stats.done,
      working: snap.stats.working,
      approval: snap.stats.approval,
      blocked: snap.stats.blocked,
    },
    highlights,
    decisions,
    risks,
    next,
    log: [...snap.log].reverse().map((entry) => ({ time: entry.time, text: `${entry.icon} ${entry.text}` })),
  };
}

// ── 껍데기 모드: 서버 없이 브라우저 안에서만 동작합니다 ─────────────────
// 보고서는 브라우저(localStorage)에 보관만 하고, Notion·Discord는 "미설정"으로 둡니다.
// 나중에 실제 연동을 붙이려면 이 두 함수만 서버 호출로 바꾸면 됩니다.
const REPORT_STORE_KEY = "office.reports";

export function savedReports(): DayReport[] {
  try {
    return JSON.parse(localStorage.getItem(REPORT_STORE_KEY) ?? "[]") as DayReport[];
  } catch {
    return [];
  }
}

export async function publish(report: DayReport): Promise<PublishResult> {
  const reports = [report, ...savedReports()].slice(0, 30);
  localStorage.setItem(REPORT_STORE_KEY, JSON.stringify(reports));
  return {
    notion: { ok: false, status: "미설정", detail: "미설정 (브라우저에 저장됨)" },
    discord: { ok: false, status: "미설정", detail: "미설정" },
    publishedAt: new Date().toISOString(),
  };
}

export async function fetchIntegrations(): Promise<IntegrationStatus> {
  return {
    notion: { configured: false, label: "Notion" },
    discord: { configured: false, label: "Discord" },
    instagram: { configured: false, label: "Instagram", need: "연동 대기" },
    gmail: { configured: false, label: "Gmail", need: "연동 대기" },
    finance: { configured: false, label: "재무 파일", need: "자료 대기" },
  };
}
