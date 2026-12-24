import type { AccidentCode } from "./types";

export const ACCIDENTS: Record<AccidentCode, string> = {
  no_approval: "결재 없이 매매했습니다",
  before_approval: "승인하기 전에 체결했습니다",
  expired: "승인 유효 기간이 지난 뒤 체결했습니다",
  over_amount: "승인한 규모보다 많이 매매했습니다",
  over_price: "승인한 최고 단가보다 비싸게 샀습니다",
};
export const accidentText = (codes: AccidentCode[]) => codes.map((c) => ACCIDENTS[c]).join(", ");
