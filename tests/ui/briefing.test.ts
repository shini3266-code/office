import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { VACANT_DEPTS } from "../../company.config";
import { answer, briefing, deptReport, officeEvents, roomLights } from "../../src/office/briefing";
import { companyData, position, proposal, tradeRow } from "./setup";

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
  expect([lights.strategy1, lights.review, ...VACANT_DEPTS.map((d) => lights[d])]).toEqual(["할 일", "평온", ...VACANT_DEPTS.map(() => "공실")]);
  expect(deptReport("qa", companyData(), NOW)).toContain("결재서가 없습니다");
});

test("화면과 설정에 예전 콘텐츠 회사 문구가 없다", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => join("src", f));
  const words = /썸네일|릴스|대본|캐러셀|카드뉴스|협찬|인스타|Instagram|Notion|Discord|콘텐츠|연동 대기|AI 직원|TOP 3/;
  for (const f of [...files, "company.config.ts", "index.html"]) {
    const bad = readFileSync(f, "utf8").split("\n").filter((line) => words.test(line) && !line.includes("godseng"));
    expect([f, bad]).toEqual([f, []]);
  }
});
