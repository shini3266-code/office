import { usd } from "./format";

type Detail = Record<string, any>;

const MESSAGES: Record<string, string | ((d: Detail) => string)> = {
  not_signed_in: "로그인이 풀렸습니다. 다시 로그인해 주세요. 쓰던 결재서는 이 기기에 남아 있습니다.",
  no_company: "아직 창업하지 않았습니다. 회사부터 만들어 주세요.",
  already_founded: "이미 창업한 회사가 있습니다. 새로고침해 주세요.",
  invalid_input: (d) => `${FIELDS[d.field] ?? "입력한 값"}을(를) 다시 확인해 주세요.`,
  rules_window_closed: "사규와 건물 목표는 분기 첫 7일(1·4·7·10월 1~7일)에만 고칠 수 있습니다.",
  incomplete: (d) => (d.fields?.length ? `빈칸이 있습니다: ${d.fields.map((f: string) => FIELDS[f] ?? f).join(", ")}` : "빈칸이 있습니다."),
  over_position_limit: (d) => (d.weight_pct
    ? `승인하면 비중이 ${d.weight_pct}%입니다. 사규 한도는 ${d.limit_pct}%이고, 지금 신청할 수 있는 금액은 ${usd(d.max_amount)}까지입니다.`
    : "사규가 정한 한 종목 한도를 넘습니다."),
  insufficient_cash: (d) => (d.available ? `쓸 수 있는 현금은 ${usd(d.available)}입니다.` : "이 돈은 이미 쓰여서 현금이 모자라게 됩니다. 입금 금액이 틀렸다면 금액 고치기를 쓰고, 아니면 나중에 산 기록부터 취소해 주세요."),
  insufficient_shares: (d) => (d.available !== undefined ? `팔 수 있는 수량은 ${d.available}주입니다.` : "보유 수량이 맞지 않습니다."),
  stale_price: (d) => `현재가가 오래됐습니다. 자본금 화면에서 먼저 갱신해 주세요${d.tickers ? `: ${d.tickers.join(", ")}` : "."}`,
  buying_blocked: "자본금이 사규 한도만큼 줄어 신규 매수가 멈췄습니다. 자본금 화면에서 원인 점검서를 써 주세요.",
  not_matured: "아직 숙성 시간이 지나지 않았습니다. 내일 다시 읽어 보고 결정하세요.",
  wrong_status: "그 사이 상태가 바뀌어 처리할 수 없습니다. 새로고침한 뒤 확인해 주세요.",
  holding_memo_required: (d) => `${d.ticker ?? "이 종목"}은(는) 보유 이유와 매도 조건이 없습니다. 자본금 화면에서 먼저 적어 주세요.`,
  cash_record_missing: (d) => `기록된 현금보다 ${d.short ? `${usd(d.short)} ` : ""}많이 샀습니다. 입금이나 환전을 먼저 기록해 주세요.`,
  goals_required: "건물 목표를 먼저 정해 주세요.",
  goals_order: "목표는 지금 순자산보다 크고, 사무실 < 한 층 < 사옥 순서로 커야 합니다. 이미 이룬 목표는 바꿀 수 없습니다.",
  closing_window: "지금은 이 달을 결산할 수 없습니다. 지난달만 이번 달 말일까지 결산할 수 있습니다.",
  board_not_ready: "아직 이사회를 열 수 없습니다. 분기 마지막 달을 결산하면 다음 분기 말까지 열 수 있습니다.",
  room_locked: "아직 열지 않은 방입니다. 승진하면 방을 열 수 있습니다.",
  invalid_pass: "출입증이 맞지 않습니다. 사규 화면에서 다시 만들어 주세요.",
  review_limit: "이번 심사 한도를 모두 썼습니다.",
  already_requested: "이미 조사를 맡긴 종목입니다. 자료가 온 뒤 다시 맡겨 주세요.",
  too_many_requests: "기다리는 의뢰가 10개입니다. 자료가 오거나 하나를 취소한 뒤 맡겨 주세요.",
  research_limit: "이번 조사 한도를 모두 썼습니다.",
  has_later_records: "뒤에 이어진 기록이 있어 처리할 수 없습니다. 나중 기록부터 취소해 주세요.",
};

const FIELDS: Record<string, string> = {
  office: "사무실 목표", floor: "한 층 목표", hq: "사옥 목표", trade: "매매", premise: "산 근거", followed_plan: "매도 조건", tag: "교훈 종류",
  lesson: "다음에 바꿀 점", prevention: "재발 방지책", cash: "현금", holdings: "종목별 수량", mismatch_note: "다른 이유", note: "한 줄 기록",
  room: "방", garden: "정원", points: "반론", report: "조사 자료", question: "궁금한 점",
  name: "회사 이름", ticker: "티커", company_name: "회사 이름", quantity: "수량", price: "단가", fee: "수수료", tax: "세금",
  fx_rate: "환율", rate: "환율", usd_amount: "금액", krw_amount: "원화 금액", fee_usd: "환전 수수료", occurred_on: "날짜",
  date: "날짜", trade_date: "체결일", price_date: "현재가 날짜", avg_cost: "평균 단가", ratio: "분할 비율", reason: "이유",
  amount_usd: "금액", max_price_usd: "최고 매수 단가", reasons: "사는 이유 3문장", why_now: "왜 지금인지", why_price: "왜 이 가격인지",
  why_size: "왜 이 비중인지", bear_cases: "망할 이유 3가지와 답변", exit_conditions: "틀렸다고 인정할 조건",
  worst_loss_usd: "최악의 손실액", worst_impact: "회사가 받을 타격", no_debt: "빚 없음 확인", understand: "사업 이해 확인",
  answer: "마지막 질문의 답", accident_note: "사고 사유", exit_condition_id: "매도 조건", proposal_id: "연결한 결재서", body: "내용",
  max_position_pct: "한 종목 한도", maturation_hours: "숙성 시간(24~168)", drawdown_pct: "매수 중단 기준",
  approval_valid_days: "승인 유효 기간(1~30)", price_valid_days: "현재가 유효 기간(1~30)",
};

export const ERROR_CODES = Object.keys(MESSAGES);

/** 서버가 낸 코드. 코드가 아니면 null */
export function errorCode(e: unknown): string | null {
  const { message = "", code = "" } = (e ?? {}) as { message?: string; code?: string };
  if (message in MESSAGES) return message;
  if (code === "42501" || code === "PGRST301" || code === "PGRST303" || /JWT/.test(message)) return "not_signed_in";
  return null;
}

export function errorDetail(e: unknown): Detail {
  try {
    return JSON.parse((e as { details?: string }).details ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function errorMessage(e: unknown): string {
  const known = errorCode(e);
  if (known) {
    const m = MESSAGES[known];
    return typeof m === "string" ? m : m(errorDetail(e));
  }
  const text = String((e as { message?: string })?.message ?? e);
  if (/invalid login credentials/i.test(text)) return "이메일이나 비밀번호가 맞지 않습니다.";
  if (/failed to fetch|load failed|networkerror|network request/i.test(text))
    return "서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요. 저장하던 중이었다면 이미 저장됐을 수 있으니 목록부터 확인해 주세요. 한동안 쓰지 않았다면 Supabase 프로젝트가 일시 중지됐을 수 있으니 Supabase 화면에서 다시 켜 주세요.";
  return `처리하지 못했습니다. (${text})`;
}
