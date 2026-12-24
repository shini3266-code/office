// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { CompanyData, GrowthStatus, RoomId } from "../../src/data/types";
import GrowthPage from "../../src/pages/growth/GrowthPage";
import { closing, companyData, growthData, growthStatus, promotion, stubApi, tradeRow } from "./setup";

const NOW = new Date("2027-04-05T00:00:00Z");
const show = (api: Partial<Api>, status: Partial<GrowthStatus>, growth: Partial<CompanyData["growth"]> = {}, over: Partial<CompanyData> = {}) => {
  const refresh = vi.fn(async () => {});
  const toast = vi.fn();
  const data = companyData({ growth: growthData({ status: growthStatus(status), ...growth }), ...over });
  return { refresh, toast, ...render(<GrowthPage api={stubApi(api)} data={data} refresh={refresh} toast={toast} now={NOW} />) };
};
const region = (name: string) => within(screen.getByRole("region", { name }));
const quarter = [
  closing({ id: 3, month: "2027-03-01", points_accident: 0, equity: "11000", net_deposits: "10000", closed_at: "2027-04-02T00:00:00Z" }),
  closing({ id: 2, month: "2027-02-01", points_review: 0, closed_at: "2027-03-02T00:00:00Z" }),
  closing({ id: 1, month: "2027-01-01", closed_at: "2027-02-02T00:00:00Z" }),
];

test("이사회를 열면 성적표와 승진 여부를 보여준다", async () => {
  const user = userEvent.setup();
  const holdBoard = vi.fn(async () => ({ quarter: "2027-01-01", points: 240, passed: true }));
  const { refresh } = show({ holdBoard }, { board_quarter: "2027-01-01" }, { closings: quarter });
  await user.click(screen.getByRole("button", { name: "2027년 1분기 이사회 열기" }));
  await waitFor(() => expect(holdBoard).toHaveBeenCalledWith("2027-01-01"));
  expect(refresh).toHaveBeenCalled();
});

const boards = [{ id: 1, quarter: "2027-01-01", points: 240, passed: true, max_drawdown_pct: "3.20", held_at: "2027-04-05T00:00:00Z" }];

test("성적표에 월별 점수, 최대 하락, 교훈, 재발 방지책이 있고 운용 성과는 승진과 관계없다고 적는다", () => {
  show({}, { rank: 2 }, {
    boards, closings: quarter,
    tradeReviews: [{ trade_id: 5, premise: "no", followed_plan: false, tag: "too_big", lesson: "작게 산다", created_at: "2027-02-10T00:00:00Z" }],
    followups: [{ trade_id: 6, prevention: "결재부터 쓴다", created_at: "2027-03-10T00:00:00Z" }, { trade_id: 7, prevention: "작년 것", created_at: "2026-11-10T00:00:00Z" }],
  });
  const text = screen.getByRole("region", { name: "2027년 1분기 성적표" }).textContent!;
  for (const t of ["1월 100점", "2월 70점", "3월 70점", "240점 / 300점", "최대 하락 -3.20%", "작게 산다", "결재부터 쓴다", "운용 +$1,000.00", "승진과 관계없음"]) expect(text).toContain(t);
  expect(text).not.toContain("작년 것");
});

test("모자라면 부족한 항목만 알려주고 나무라지 않는다", () => {
  show({}, {}, { boards: [{ ...boards[0], points: 140, passed: false }], closings: quarter.slice(0, 2) });
  const text = screen.getByRole("region", { name: "2027년 1분기 성적표" }).textContent!;
  expect(text).toContain("다음에 채울 것: 1월 결산 100점, 2월 복기 30점, 3월 재발 방지책 30점");
  expect(text).not.toMatch(/강등|실패|탈락/);
});

test("창업하기 전 달은 부족한 항목에서 뺀다", () => {
  show({}, {}, { boards: [{ ...boards[0], points: 140, passed: false }], closings: quarter.slice(0, 2) },
    { company: { name: "나무투자", founded_at: "2027-02-03T00:00:00Z" } });
  expect(screen.getByRole("region", { name: "2027년 1분기 성적표" }).textContent).not.toContain("1월 결산 100점");
});

test("승진했으면 아직 열지 않은 방만 고를 수 있고, 나갔다 와도 고를 수 있다", async () => {
  const user = userEvent.setup();
  const openRoom = vi.fn(async () => {});
  // 결산이나 이사회를 막 마친 상태가 아니라 새로 연 화면이다
  show({ openRoom }, { open_promotion_id: 9, rank: 2, rooms: ["reels"] });
  const picker = region("새 방 고르기");
  expect(picker.getAllByRole("button").map((b) => b.textContent)).toEqual([
    expect.stringContaining("기록 보관실"), expect.stringContaining("교육실"), expect.stringContaining("서한실"), expect.stringContaining("옥상 정원")]);
  expect(screen.queryByRole("region", { name: "아직 열지 않은 방" })).toBeNull(); // 같은 목록을 두 번 보여주지 않는다
  await user.click(picker.getByRole("button", { name: /교육실/ }));
  await waitFor(() => expect(openRoom).toHaveBeenCalledWith(9, "strategy2"));
});

test("열린 방의 내용만 보이고 닫힌 방은 이름만 보인다", () => {
  show({}, { rooms: ["reels"], rank: 1 }, { promotions: [promotion({ room_id: "reels", opened_at: "2027-01-06T00:00:00Z" })] });
  expect(region("역사관").getByText("나무투자 창업")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "교육실" })).toBeNull();
  expect(region("아직 열지 않은 방").getByText(/교육실/)).toBeTruthy();
});

const open = (...rooms: RoomId[]) => ({ rooms, rank: rooms.length });

test("기록 보관실에서 종목과 낱말로 결산과 복기를 찾는다", async () => {
  const user = userEvent.setup();
  show({}, open("brand"), {
    closings: [closing({ note: "차분했다" }), closing({ id: 2, month: "2027-01-01", note: "바빴다" })],
    tradeReviews: [{ trade_id: 5, premise: "yes", followed_plan: true, tag: "too_big", lesson: "작게 산다", created_at: "2027-02-10T00:00:00Z" }],
  }, { trades: [tradeRow({ id: 5, kind: "sell", ticker: "NVDA" })] });
  const room = region("기록 보관실");
  expect(room.getAllByRole("listitem")).toHaveLength(3);
  await user.type(room.getByLabelText("찾기"), "nvda");
  expect(room.getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("작게 산다")]);
  await user.clear(room.getByLabelText("찾기"));
  await user.type(room.getByLabelText("찾기"), "차분");
  expect(room.getAllByRole("listitem")).toHaveLength(1);
  await user.type(room.getByLabelText("찾기"), "없는말");
  expect(room.getByText("찾은 기록이 없습니다.")).toBeTruthy();
});

test("교육실은 교훈을 많은 순서로 보여주고, 복기가 없으면 없다고 말한다", () => {
  const { unmount } = show({}, open("strategy2"));
  expect(region("교육실").getByText("아직 복기가 없습니다.")).toBeTruthy();
  unmount();
  show({}, open("strategy2"), { tradeReviews: [{ trade_id: 5, premise: "yes", followed_plan: true, tag: "too_big", lesson: "x", created_at: "2027-02-10T00:00:00Z" }] });
  expect(region("교육실").getByRole("listitem").textContent).toBe("비중이 컸다1번");
});

test("편지는 열리는 날 전에는 본문을 숨긴다", async () => {
  const user = userEvent.setup();
  const writeLetter = vi.fn(async () => {});
  const letter = { id: 1, quarter: "2026-01-01", body: "작년의 나에게", written_at: "2026-02-01T00:00:00Z", opens_at: "2027-02-01T00:00:00Z" };
  const { unmount } = show({ writeLetter }, open("carousel"), { letters: [{ ...letter, id: 2, quarter: "2027-01-01", body: "아직 비밀", opens_at: "2028-02-01T00:00:00Z" }, letter] });
  const room = region("서한실");
  expect(room.getByText("작년의 나에게")).toBeTruthy();
  expect(screen.queryByText("아직 비밀")).toBeNull();
  expect(room.getByText(/2028년 2월 1일에 열립니다/)).toBeTruthy();
  await user.type(room.getByLabelText("1년 뒤의 나에게"), "잘 지내?");
  await user.click(room.getByRole("button", { name: "편지 봉하기" }));
  await waitFor(() => expect(writeLetter).toHaveBeenCalledWith("잘 지내?"));
  unmount();
  show({}, open("carousel"), { letters: [{ ...letter, quarter: "2027-04-01", opens_at: "2028-04-01T00:00:00Z" }] });
  expect(screen.queryByLabelText("1년 뒤의 나에게")).toBeNull(); // 이번 분기에는 이미 썼다
});

test("정원에서 고양이와 장식을 고른다", async () => {
  const user = userEvent.setup();
  const saveGarden = vi.fn(async () => {});
  show({ saveGarden }, { ...open("partner"), garden: { cat: "none", decor: ["tree"] } });
  const room = region("옥상 정원");
  await user.selectOptions(room.getByLabelText("고양이"), "치즈");
  await user.click(room.getByLabelText("연못"));
  await user.click(room.getByLabelText("나무"));
  await user.click(room.getByRole("button", { name: "정원 저장" }));
  await waitFor(() => expect(saveGarden).toHaveBeenCalledWith({ cat: "cheese", decor: ["pond"] }));
});

test("사규를 고칠 수 있는 기간이면 이사회에서 사규집으로 갈 수 있다", () => {
  show({}, { board_quarter: "2027-01-01" }, { closings: quarter });
  expect(screen.getByRole("link", { name: "사규 고치러 가기" }).getAttribute("href")).toBe("#rules");
});

test("분기 중간에 창업해 세 달이 안 되면 다음 분기부터라고 알려준다", () => {
  show({}, {}, { boards: [{ ...boards[0], points: 100, passed: false }], closings: [closing({ month: "2027-03-01" })] },
    { company: { name: "나무투자", founded_at: "2027-03-03T00:00:00Z" } });
  const text = screen.getByRole("region", { name: "2027년 1분기 성적표" }).textContent!;
  expect(text).toContain("창업한 분기라 세 달을 채우지 못했습니다. 다음 분기부터 승진할 수 있습니다.");
  expect(text).not.toContain("다음에 채울 것");
});

test("쓰던 편지는 화면을 다시 열어도 남아 있다", async () => {
  const user = userEvent.setup();
  const { unmount } = show({}, open("carousel"));
  await user.type(screen.getByLabelText("1년 뒤의 나에게"), "쓰던 편지");
  unmount();
  show({}, open("carousel"));
  expect(screen.getByLabelText<HTMLTextAreaElement>("1년 뒤의 나에게").value).toBe("쓰던 편지");
});
