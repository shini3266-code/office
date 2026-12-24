import { expect, test } from "vitest";
import { goalProgress, lessonRanking, monthName, operations, quarterMonths, quarterName, timeline } from "../../src/data/growth";
import type { TradeReview } from "../../src/data/types";
import { closing, companyData, growthData, growthStatus, promotion, tradeRow } from "./setup";

test("다음 건물까지 얼마나 왔는지", () => {
  expect(goalProgress(growthStatus({ building: 1, equity: "34000.00" }))).toEqual({ next: "한 층", goal: "50000", pct: 68 });
  expect(goalProgress(growthStatus({ building: 0, equity: "25000.00" }))).toEqual({ next: "사무실", goal: "20000", pct: 100 });
  expect(goalProgress(growthStatus({ building: 0, equity: "19999.99" })).pct).toBe(99); // 닿기 전에는 100이 아니다
  expect(goalProgress(growthStatus({ building: 3 }))).toEqual({ next: null, goal: null, pct: 100 });
  expect(goalProgress(growthStatus({ goals: null }))).toEqual({ next: "사무실", goal: null, pct: 0 });
});

test("운용으로 늘거나 준 돈", () => {
  expect(operations("34000.00", "30000")).toBe("4000.00");
  expect(operations("26000.10", "30000")).toBe("-3999.90");
  expect(operations("123456789012345.67", "0.01")).toBe("123456789012345.66");
});

test("교훈은 많은 순서로, 계획대로 한 것은 실수가 아니라 마지막에", () => {
  const review = (tag: TradeReview["tag"], trade_id: number): TradeReview =>
    ({ trade_id, tag, premise: "yes", followed_plan: true, lesson: "x", created_at: "2027-01-01T00:00:00Z" });
  expect(lessonRanking([review("as_planned", 1), review("as_planned", 2), review("as_planned", 3), review("sold_late", 4), review("sold_early", 5), review("sold_early", 6)]))
    .toEqual([{ tag: "sold_early", count: 2 }, { tag: "sold_late", count: 1 }, { tag: "as_planned", count: 3 }]);
  expect(lessonRanking([])).toEqual([]);
});

test("연표에는 창업, 건물, 승진, 방만 시간순으로 나오고 매매는 없다", () => {
  const data = companyData({
    trades: [tradeRow()],
    growth: growthData({
      closings: [closing({ id: 2, month: "2027-01-01", building: 1, closed_at: "2027-02-02T00:00:00Z" }), closing({ building: 1 })],
      promotions: [promotion({ earned_at: "2027-01-05T00:00:01Z", room_id: "reels", opened_at: "2027-01-06T00:00:00Z" })],
    }),
  });
  expect(timeline(data).map((e) => e.text)).toEqual([
    "나무투자 창업", "사무실로 이사", "대표로 승진", "역사관을 열었습니다",
  ]);
});

test("분기와 달 이름", () => {
  expect(quarterMonths("2027-10-01")).toEqual(["2027-10-01", "2027-11-01", "2027-12-01"]);
  expect(quarterName("2027-10-01")).toBe("2027년 4분기");
  expect(monthName("2026-12-01")).toBe("12월");
});
