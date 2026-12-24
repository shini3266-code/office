// 인사기록부 — 직원 + 대표 1명
// 실제 내용은 프로젝트 루트의 company.config.ts 에서 가져옵니다.
// 이 파일은 고칠 필요 없어요. 이름·성격·색을 바꾸려면 company.config.ts 를 여세요.

import { CEO_PROFILE, STAFF_LIST } from "../../company.config";

export type StaffSeed = {
  id: string;
  name: string;
  role: string;
  deptId: string;
  rank: "lead" | "member" | "ceo";
  hair: string;
  shirt: string;
  accent: string;
  skin: string;
  /** 자리를 비웠을 때 혼잣말하는 생각 */
  thoughts: string[];
};

const SKIN = ["#ffdcc4", "#f7cdae", "#ffe3cf", "#eec39f"];

function skin(i: number) {
  return SKIN[i % SKIN.length];
}

let seq = 0;
function make(
  dept: string,
  rank: StaffSeed["rank"],
  name: string,
  role: string,
  colors: [string, string, string],
  thoughts: string[],
): StaffSeed {
  const i = seq++;
  return {
    id: `${dept}-${rank === "lead" ? "lead" : `m${i}`}`,
    name,
    role,
    deptId: dept,
    rank,
    hair: colors[0],
    shirt: colors[1],
    accent: colors[2],
    skin: skin(i),
    thoughts,
  };
}

export const CEO: StaffSeed = {
  id: "ceo",
  name: CEO_PROFILE.name,
  role: CEO_PROFILE.role,
  deptId: "ceo",
  rank: "ceo",
  hair: CEO_PROFILE.hair,
  shirt: CEO_PROFILE.shirt,
  accent: CEO_PROFILE.accent,
  skin: CEO_PROFILE.skin,
  thoughts: [...CEO_PROFILE.thoughts],
};

export const STAFF: StaffSeed[] = STAFF_LIST.map((s) =>
  make(s.dept, s.rank, s.name, s.role, s.colors, s.thoughts),
);

/** 열지 않은 방의 팀장도 들어 있다. 실제로 있는지는 Company.agentById로 확인한다. */
export const DEPT_LEAD: Record<string, StaffSeed> = Object.fromEntries(
  STAFF.filter((s) => s.rank === "lead").map((s) => [s.deptId, s]),
);
