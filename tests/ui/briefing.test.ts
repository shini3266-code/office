import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { UNLOCKABLE } from "../../company.config";
import { answer, briefing, celebrations, deptReport, isOpen, meetingLines, officeEvents, roomLights } from "../../src/office/briefing";
import type { CompanyData, GrowthStatus, RoomId } from "../../src/data/types";
import { aiReview, closing, companyData, growthData, growthStatus, position, promotion, proposal, reportedRequest, researchData, reviewerData, tradeRow, waitingRequest } from "./setup";

const NOW = new Date("2026-12-25T00:00:00Z");
const status = (over = {}) => ({ ...companyData().status, ...over });

test("승인 가능해진 결재서는 투자위원회가 보고하고, 같은 일은 같은 번호를 쓴다", () => {
  const data = companyData({ proposals: [proposal()] });
  expect(officeEvents(data, new Date("2026-12-24T23:59:59Z"))).toEqual([]);
  const events = officeEvents(data, NOW);
  expect(events).toEqual([{ key: expect.any(String), deptId: "strategy1", text: "AAPL 매수 결재서가 승인 가능합니다. 처음부터 다시 읽어 주세요." }]);
  expect(officeEvents(data, new Date(NOW.getTime() + 60_000))).toEqual(events);
});

test("사고 기록은 감사실이 하루 동안만 보고하고, 취소한 기록은 말하지 않는다", () => {
  const trade = tradeRow({ accident_codes: ["no_approval"], accident_note: "급했다", created_at: "2026-12-24T12:00:00Z" });
  expect(officeEvents(companyData({ trades: [trade] }), NOW)).toEqual([
    { key: "accident:1", deptId: "review", text: "AAPL 매매를 사고로 기록했습니다. 결재 없이 매매했습니다. 숨기지 않고 적어 주셔서 다행입니다." }]);
  expect(officeEvents(companyData({ trades: [trade] }), new Date("2026-12-26T00:00:00Z"))).toEqual([]);
  expect(officeEvents(companyData({ trades: [{ ...trade, canceled_at: "2026-12-24T13:00:00Z" }] }), NOW)).toEqual([]);
});

test("매수 중단은 리스크 관리실이, 오래된 현재가는 재무팀이 보고한다", () => {
  const data = companyData({ status: status({ buy_blocked: true, drawdown_pct: "16.20", positions: [position({ price_stale: true })] }) });
  expect(officeEvents(data, NOW).map((e) => [e.deptId, e.text])).toEqual([
    ["ops", "최고점보다 16.20% 줄어 신규 매수를 멈췄습니다. 원인 점검서를 써 주세요."],
    ["finance", "AAPL 현재가가 오래됐습니다. 새 가격을 입력해 주세요."],
  ]);
});

test("비중 답변은 실제 숫자만 말한다", () => {
  const data = companyData({ status: status({ positions: [position()] }) });
  expect(answer("aapl 비중 알려줘", data, NOW)).toEqual({ deptId: "ops", text: "AAPL 비중은 8.20%입니다. 사규 한도는 10%입니다." });
});

test.each([
  ["승인 대기 있어?", "strategy1", "승인 가능 1건"],
  ["현금 얼마야", "finance", "$9,000.00"],
  ["사고 기록 보여줘", "review", "사고 기록은 없습니다"],
  ["사규가 뭐였지", "ops", "한 종목 한도 10%"],
  ["현황 보고", "secretary", "AAPL 매수"],
  ["감사실 뭐해?", "review", "사고 기록은 없습니다"],
])("“%s”에 %s가 데이터로 답한다", (q, deptId, part) => {
  const a = answer(q, companyData({ proposals: [proposal()] }), NOW);
  expect(a.deptId).toBe(deptId);
  expect(a.text).toContain(part);
});

test("모르는 말에는 하는 척하지 않고 할 수 있는 질문을 알려준다", () => {
  const { deptId, text } = answer("유망한 종목 찾아줘", companyData(), NOW);
  expect(deptId).toBe("secretary");
  expect(text).toContain("기록에 있는 것만");
  expect(text).toContain("현황");
});

test("할 일이 없으면 아무것도 안 하는 것도 괜찮다고 말한다", () => {
  expect(briefing(companyData(), NOW)).toEqual(["오늘 급한 일은 없습니다. 아무것도 사지 않는 것도 결정입니다."]);
});

test("브리핑은 해야 할 일을 빠짐없이 모은다", () => {
  const data = companyData({
    proposals: [proposal(), proposal({ id: "b", ready_at: "2026-12-26T00:00:00Z" }), proposal({ id: "c", status: "approved", expires_at: "2026-12-30T00:00:00Z" })],
    status: status({ positions: [position({ over_limit: true })] }),
  });
  const text = briefing(data, NOW).join("\n");
  for (const part of ["승인 가능 1건", "숙성 중 1건", "승인 후 미체결 1건", "한도 초과", "보유 메모"]) expect(text).toContain(part);
});

test("방마다 상태등이 있고 공실은 공실로 표시한다", () => {
  const lights = roomLights(companyData({ proposals: [proposal()] }), NOW);
  expect(Object.keys(lights)).toHaveLength(12);
  expect([lights.strategy1, lights.review, ...UNLOCKABLE.map((d) => lights[d])]).toEqual(["할 일", "평온", ...UNLOCKABLE.map(() => "공실")]);
  expect(deptReport("qa", companyData(), NOW)).toContain("결재서가 없습니다");
});

test("화면과 설정에 예전 콘텐츠 회사 문구가 없다", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => join("src", f));
  const words = /썸네일|릴스|대본|캐러셀|카드뉴스|협찬|인스타|Instagram|Notion|Discord|콘텐츠|연동 대기|TOP 3/;
  for (const f of [...files, "company.config.ts", "index.html"]) {
    const bad = readFileSync(f, "utf8").split("\n").filter((line) => words.test(line) && !line.includes("godseng"));
    expect([f, bad]).toEqual([f, []]);
  }
});

const grown = (st: Partial<GrowthStatus>, growth: Partial<CompanyData["growth"]> = {}) =>
  companyData({ growth: growthData({ status: growthStatus(st), ...growth }) });
const JAN = new Date("2027-01-05T06:00:00Z");
const review = (trade_id: number, tag: "too_big" | "sold_early") =>
  ({ trade_id, premise: "yes" as const, followed_plan: true, tag, lesson: "작게 산다", created_at: "2027-01-05T00:00:00Z" });

test("결산할 달이 있으면 비서실 브리핑에 마감일과 함께 나온다", () => {
  expect(briefing(grown({ closable_month: "2026-12-01" }), JAN)).toEqual(["12월 결산을 할 수 있습니다. 1월 31일까지입니다."]);
  expect(briefing(grown({ closable_month: "2027-01-01" }), JAN)).toEqual(["1월 결산을 할 수 있습니다. 2월 28일까지입니다."]);
  expect(roomLights(grown({ closable_month: "2026-12-01" }), JAN).secretary).toBe("할 일");
});

test("쓰지 않은 복기와 재발 방지책 수를 감사실이 말한다", () => {
  const data = grown({ to_review: [1, 2], to_follow_up: [3] });
  expect(deptReport("review", data, JAN)).toContain("남은 일은 복기 2건, 재발 방지책 1건입니다.");
  expect(roomLights(data, JAN).review).toBe("할 일");
  expect(deptReport("review", companyData(), JAN)).toBe("사고 기록은 없습니다.");
});

test("이사회를 열 수 있거나 방을 고를 수 있으면 비서실이 알린다", () => {
  expect(briefing(grown({ board_quarter: "2027-01-01", open_promotion_id: 3 }), JAN)).toEqual([
    "승진했습니다. 새로 열 방을 골라 주세요.", "2027년 1분기 이사회를 열 수 있습니다."]);
});

test("새 방의 보고는 기록에 있는 것만 말한다", () => {
  const rooms: RoomId[] = ["brand", "strategy2", "reels", "carousel", "partner"];
  const empty = grown({ rooms });
  expect(rooms.map((r) => deptReport(r, empty, JAN))).toEqual([
    "아직 보관한 기록이 없습니다.", "아직 복기가 없습니다.", "연표에 적힌 일은 1건입니다. 가장 최근은 “나무투자 창업”입니다.",
    "맡아 둔 편지가 없습니다.", "정원은 아직 비어 있습니다."]);
  const letter = { id: 1, quarter: "2027-01-01", body: "비밀 이야기", written_at: "2027-01-02T00:00:00Z", opens_at: "2028-01-02T00:00:00Z" };
  const full = grown({ rooms, garden: { cat: "cheese", decor: ["tree", "pond"] } }, {
    closings: [closing()], tradeReviews: [review(1, "too_big"), review(2, "too_big"), review(3, "sold_early")],
    letters: [letter, { ...letter, id: 2, opens_at: "2027-01-03T00:00:00Z" }] });
  expect(deptReport("brand", full, JAN)).toBe("보관한 기록은 결산 1건, 복기 3건입니다.");
  expect(deptReport("strategy2", full, JAN)).toBe("가장 자주 적은 교훈은 “비중이 컸다”입니다. 모두 2번입니다.");
  expect(deptReport("carousel", full, JAN)).toBe("봉한 편지 1통, 열린 편지 1통이 있습니다. 다음 편지는 2028년 1월 2일에 열립니다.");
  expect(deptReport("partner", full, JAN)).toBe("정원에 있는 것: 치즈 고양이, 나무, 연못.");
});

test("닫힌 방은 회의에 부르지 않고 질문에도 답하지 않는다", () => {
  const data = companyData();
  expect(isOpen("strategy2", data)).toBe(false);
  expect(isOpen("ops", data)).toBe(true);
  expect(meetingLines(data, JAN).map(([id]) => id)).toEqual(["research", "strategy1", "qa", "finance", "review", "ops"]);
  expect(answer("교육실 보고해 주세요", data, JAN)).toEqual({ deptId: "secretary", text: "교육실은 아직 열지 않았습니다. 승진하면 열 수 있습니다." });
  const open = grown({ rooms: ["strategy2"] });
  expect(roomLights(open, JAN).strategy2).toBe("평온");
  expect(answer("교육실 보고해 주세요", open, JAN)).toEqual({ deptId: "strategy2", text: "아직 복기가 없습니다." });
  expect(meetingLines(open, JAN).map(([id]) => id)).toContain("strategy2");
});

test("방을 다 열어도 회의에서 기존 여섯 방이 빠지지 않는다", () => {
  const data = grown({ rooms: ["partner", "carousel", "reels", "brand", "strategy2"] });
  expect(meetingLines(data, JAN).map(([id]) => id).slice(0, 8)).toEqual(expect.arrayContaining(["research", "strategy1", "qa", "finance", "review", "ops"]));
});

test("축하는 하루 안에 생긴 승진과 건물 승급에만 한다", () => {
  const promotions = [promotion({ id: 2, source: "board" }), promotion({ earned_at: "2026-10-01T00:00:00Z" })];
  const closings = [closing({ id: 3, building: 1 }), closing({ id: 2, month: "2026-11-01", building: 0, closed_at: "2026-12-02T00:00:00Z" })];
  const data = grown({}, { promotions, closings });
  expect(celebrations(data, JAN)).toEqual([
    { key: "building:3", text: "회사가 사무실로 이사했습니다!" }, { key: "promotion:2", text: "책임 대표로 승진하셨습니다!" }]);
  expect(celebrations(data, new Date("2027-01-06T00:00:01Z"))).toEqual([]);
  expect(celebrations(grown({}, { closings: [closing({ id: 4, building: 1 }), closing({ building: 1, month: "2026-11-01", closed_at: "2026-12-02T00:00:00Z" })] }), JAN)).toEqual([]);
  expect(celebrations(companyData({ trades: [tradeRow({ created_at: JAN.toISOString() })], status: status({ equity: "999999.00" }) }), JAN)).toEqual([]);
});

test("반대 심사역은 남긴 반론 수만 말하고 하루 지난 반론은 다시 알리지 않는다", () => {
  const data = companyData({ proposals: [proposal()], reviewer: reviewerData({}, [aiReview()]) });
  const at = (iso: string) => new Date(iso);
  expect(deptReport("qa", data, at("2026-12-24T12:00:00Z"))).toBe("AAPL 결재서에 반론 3개를 남겼습니다.");
  const told = (iso: string, d = data) => officeEvents(d, at(iso)).filter((e) => e.key.startsWith("review:"));
  expect(told("2026-12-25T11:41:00Z")).toEqual([{ key: "review:1", deptId: "qa", text: "AAPL 결재서에 반론 3개를 남겼습니다. 승인하기 전에 읽어 주세요." }]);
  expect(told("2026-12-25T11:41:01Z")).toEqual([]);
  const old = companyData({ proposals: [proposal({ submitted_at: "2026-12-24T11:50:00Z" })], reviewer: reviewerData({}, [aiReview()]) });
  expect(told("2026-12-24T12:00:00Z", old)).toEqual([]);
  expect(deptReport("qa", old, at("2026-12-24T12:00:00Z"))).toBe("반론을 기다리는 매수 결재서가 1건 있습니다.");
});

test("애널리스트는 자료가 왔다는 것과 기다리는 건수만 말한다", () => {
  const at = (iso: string) => new Date(iso);
  const data = companyData({ research: researchData([waitingRequest({ ticker: "MSFT" }), waitingRequest({ id: "x", ticker: "GONE", canceled_at: "2026-12-24T01:00:00Z" }), reportedRequest()]) });
  expect(deptReport("research", data, at("2026-12-25T10:45:00Z"))).toBe("COST 자료를 올렸습니다. 조사를 기다리는 종목이 1건 있습니다.");
  expect(deptReport("research", data, at("2026-12-25T10:45:01Z"))).toBe("조사를 기다리는 종목이 1건 있습니다.");
  const told = (iso: string) => officeEvents(data, at(iso)).filter((e) => e.deptId === "research");
  expect(told("2026-12-25T10:45:00Z")).toEqual([{ key: `research:${reportedRequest().id}`, deptId: "research", text: "COST 조사 자료를 올렸습니다. 결재실에서 읽어 주세요." }]);
  expect(told("2026-12-25T10:45:01Z")).toEqual([]);
  const writing = { ...data, proposals: [proposal({ status: "draft" })] };
  expect(deptReport("research", writing, at("2026-12-26T00:00:00Z"))).toBe("작성 중인 매수 결재서 1건 가운데 0건은 사는 이유가 덜 채워졌습니다. 조사를 기다리는 종목이 1건 있습니다.");
  expect(deptReport("research", companyData(), NOW)).toBe("작성 중인 매수 결재서가 없습니다. 기다리는 조사 의뢰도 없습니다.");
});

test("조사를 물으면 애널리스트가 답하고, 모르는 말에는 조사를 맡길 곳을 알려 준다", () => {
  expect(answer("조사 자료 왔어?", companyData(), NOW)).toEqual({ deptId: "research", text: "작성 중인 매수 결재서가 없습니다. 기다리는 조사 의뢰도 없습니다." });
  expect(answer("오늘 날씨", companyData(), NOW).text).toContain("종목을 추천하지는 않아요. 조사는 결재실의 ‘조사 의뢰’에 맡겨 주세요.");
});
