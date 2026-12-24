// 사무실 설정: 방 이름, 직원, 대표 캐릭터.
// 부서 id와 12개라는 수는 사무실 배치(4열 × 3행)에 묶여 있어 바꾸지 않는다.
// 방마다 팀장(lead)은 한 명이고, 열지 않은 방의 직원은 나오지 않는다.

/** 대표(나) */
export const CEO_PROFILE = {
  name: "대표님",
  role: "대표 · 최종 의사결정",
  hair: "#42283a",
  shirt: "#ff8fc0",
  accent: "#fff3b0",
  skin: "#ffdcc4",
  thoughts: ["첫 번째 임무는 폐업하지 않는 것.", "우리 상품은 좋은 의사결정이다."],
};

/** task: 하는 일 */
export const DEPARTMENTS = [
  { id: "research", name: "애널리스트실", short: "analyst.lab", icon: "🔎", task: "사는 이유를 3문장으로 요구합니다" },
  { id: "brand", name: "기록 보관실", short: "archive", icon: "🗄️", task: "지난 결산과 복기를 모아 둡니다" },
  { id: "strategy1", name: "투자위원회", short: "committee.room", icon: "⚖️", task: "왜 지금, 이 가격, 이 비중인지 묻습니다" },
  { id: "qa", name: "반대 심사실", short: "devil.advocate", icon: "🧐", task: "망할 이유 3가지와 답변을 요구합니다" },
  { id: "strategy2", name: "교육실", short: "study.room", icon: "📚", task: "자주 적은 교훈을 셉니다" },
  { id: "reels", name: "역사관", short: "history", icon: "🏛️", task: "회사가 걸어온 길을 보여줍니다" },
  { id: "carousel", name: "서한실", short: "letters", icon: "✉️", task: "1년 뒤의 나에게 쓴 편지를 맡아 둡니다" },
  { id: "partner", name: "옥상 정원", short: "roof.garden", icon: "🌿", task: "고양이와 장식을 돌봅니다" },
  { id: "finance", name: "재무팀", short: "finance.desk", icon: "💰", task: "자본금과 수수료, 세금을 기록합니다" },
  { id: "review", name: "감사실", short: "audit.office", icon: "🗂️", task: "결재 없는 매매를 기록합니다" },
  { id: "ops", name: "리스크 관리실", short: "risk.control", icon: "🛡️", task: "비중, 현금, 손실 한도를 지킵니다" },
  { id: "secretary", name: "비서실", short: "secretary.desk", icon: "📋", task: "오늘 할 일을 정리합니다" },
];

/** 승진할 때마다 하나씩 여는 방. 열기 전에는 직원이 없다. */
export const UNLOCKABLE = ["brand", "strategy2", "reels", "carousel", "partner"];

/** colors: 머리, 옷, 포인트 / thoughts: 혼잣말. 실제로 하지 않은 분석을 한 것처럼 쓰지 않는다. */
export type StaffEntry = {
  dept: string;
  rank: "lead" | "member";
  name: string;
  role: string;
  colors: [string, string, string];
  thoughts: string[];
};

export const STAFF_LIST: StaffEntry[] = [
  { dept: "research", rank: "lead", name: "김서연", role: "수석 애널리스트", colors: ["#6b3d34", "#fff3b0", "#ff8fc0"],
    thoughts: ["세 문장으로 못 쓰면 탈락이에요.", "무엇으로 돈을 버는 회사인지부터요."] },
  { dept: "research", rank: "member", name: "오태윤", role: "애널리스트", colors: ["#2f2a3d", "#c9b8ff", "#b8f0dd"],
    thoughts: ["이야기 말고 숫자를 보고 싶어요.", "좋은 회사와 좋은 가격은 달라요."] },

  { dept: "strategy1", rank: "lead", name: "최아름", role: "투자위원장", colors: ["#8a4a3c", "#ff8fc0", "#fff3b0"],
    thoughts: ["왜 하필 지금일까요?", "하루 더 묵혀도 늦지 않아요."] },
  { dept: "strategy1", rank: "member", name: "정유진", role: "투자위원", colors: ["#3b2a35", "#b8f0dd", "#c9b8ff"],
    thoughts: ["5년간 시장이 닫혀도 갖고 싶나요?", "통째로 사도 만족할 가격일까요?"] },

  { dept: "qa", rank: "lead", name: "윤규아", role: "반대 심사역", colors: ["#1f1b2e", "#c9b8ff", "#ff5fa8"],
    thoughts: ["이 회사가 망한다면 왜일까요?", "반론에 답이 없으면 못 넘어가요."] },
  { dept: "qa", rank: "member", name: "강태오", role: "반대 심사역", colors: ["#5a3a2e", "#e7ddff", "#b8f0dd"],
    thoughts: ["모두 좋다고 할 때가 더 무서워요.", "틀릴 수 있다는 걸 적어 둬요."] },

  { dept: "ops", rank: "lead", name: "안도현", role: "리스크 관리자", colors: ["#2a2a35", "#b8f0dd", "#fff3b0"],
    thoughts: ["한 번의 실패로 망하면 안 돼요.", "한도는 기분이 아니라 사규로 정해요."] },
  { dept: "ops", rank: "member", name: "천유나", role: "리스크 담당", colors: ["#7a453c", "#fff3b0", "#ff8fc0"],
    thoughts: ["최악의 경우부터 계산해요.", "매도 조건은 사기 전에 정해요."] },

  { dept: "review", rank: "lead", name: "강성아", role: "감사관", colors: ["#4a3a5a", "#ffd1e5", "#c9b8ff"],
    thoughts: ["원칙을 어기고 번 돈도 사고예요.", "솔직한 기록이 제일 값져요."] },
  { dept: "review", rank: "member", name: "마지훈", role: "감사 담당", colors: ["#2f3a2e", "#c9b8ff", "#fff3b0"],
    thoughts: ["수익률은 채점하지 않아요.", "빠진 기록이 없는지 봐요."] },

  { dept: "finance", rank: "lead", name: "오재민", role: "재무팀장", colors: ["#3a2a20", "#b8f0dd", "#ff8fc0"],
    thoughts: ["수수료와 세금도 비용이에요.", "생활비와 회사 돈은 따로예요."] },
  { dept: "finance", rank: "member", name: "심우진", role: "회계 담당", colors: ["#55433a", "#fff3b0", "#c9b8ff"],
    thoughts: ["센트까지 맞춰야 마음이 편해요.", "환전 기록도 남겨 주세요."] },

  { dept: "secretary", rank: "lead", name: "김세리", role: "비서실장", colors: ["#7a453c", "#c9b8ff", "#c9b8ff"],
    thoughts: ["대표님이 결정할 것만 추려요.", "없는 일은 만들지 않아요."] },
  { dept: "secretary", rank: "member", name: "홍보람", role: "일정 담당", colors: ["#334a3a", "#ffe6f2", "#fff3b0"],
    thoughts: ["주말에는 30분만 정리해요.", "아무것도 안 사는 달도 정상이에요."] },

  // 아래 다섯 명은 방을 열면 들어온다.
  { dept: "brand", rank: "lead", name: "문하람", role: "기록 담당", colors: ["#4b3a2f", "#e7ddff", "#fff3b0"],
    thoughts: ["지난 기록이 제일 좋은 선생님이에요.", "종목 이름으로 찾아보세요."] },
  { dept: "strategy2", rank: "lead", name: "배시온", role: "교육 담당", colors: ["#2f2a3d", "#b8f0dd", "#ff8fc0"],
    thoughts: ["같은 실수를 세어 보면 보여요.", "계획대로 한 날도 적어 둬요."] },
  { dept: "reels", rank: "lead", name: "임다온", role: "역사 담당", colors: ["#6b3d34", "#ffd1e5", "#c9b8ff"],
    thoughts: ["천천히 자란 회사가 오래가요.", "창업한 날을 기억하시죠?"] },
  { dept: "carousel", rank: "lead", name: "서이든", role: "편지 담당", colors: ["#3a2a20", "#fff3b0", "#b8f0dd"],
    thoughts: ["봉한 편지는 저도 안 읽어요.", "1년은 생각보다 금방이에요."] },
  { dept: "partner", rank: "lead", name: "한봄", role: "정원 담당", colors: ["#7a453c", "#b8f0dd", "#fff3b0"],
    thoughts: ["물은 조금씩, 자주요.", "급할 땐 정원 한 바퀴 도세요."] },
];
