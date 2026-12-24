// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { CompanyData, GrowthStatus } from "../../src/data/types";
import GrowthCard from "../../src/office/GrowthCard";
import GrowthPage from "../../src/pages/growth/GrowthPage";
import Shell from "../../src/Shell";
import { closing, companyData, flowRow, growthData, growthStatus, position, stubApi, tradeRow } from "./setup";

const NOW = new Date("2027-01-05T00:00:00Z");
const dataWith = (status: Partial<GrowthStatus>, over: Partial<CompanyData> = {}) =>
  companyData({ growth: growthData({ status: growthStatus(status) }), ...over });
const show = (api: Partial<Api>, data: CompanyData) => {
  const refresh = vi.fn(async () => {});
  const toast = vi.fn();
  const view = render(<GrowthPage api={stubApi(api)} data={data} refresh={refresh} toast={toast} now={NOW} />);
  return { refresh, toast, ...view };
};
const type = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, text);
};
const held = { ...companyData().status, cash: "9000.00", positions: [position()] };
const done = { month: "2026-12-01", points_close: 40, points_review: 30, points_accident: 0, building: 1 };

test("처음에는 목표 세 칸이 제안값으로 채워져 있고 저장하면 서버에 보낸다", async () => {
  const user = userEvent.setup();
  const setBuildingGoals = vi.fn(async () => {});
  show({ setBuildingGoals }, dataWith({ goals: null, can_change_goals: true, suggested_goals: { office: "20000.00", floor: "50000.00", hq: "100000.00" } }));
  expect(screen.getByLabelText<HTMLInputElement>("사무실 목표 (달러)").value).toBe("20000.00");
  await type(user, "사옥 목표 (달러)", "200,000");
  await user.click(screen.getByRole("button", { name: "목표 저장" }));
  await waitFor(() => expect(setBuildingGoals).toHaveBeenCalledWith({ office: "20000.00", floor: "50000.00", hq: "200000" }));
});

test("분기 첫 7일이 아니면 목표를 바꾸는 칸이 없다", () => {
  show({}, dataWith({}));
  expect(screen.queryByLabelText("사무실 목표 (달러)")).toBeNull();
});

test("카드에 건물, 직급, 다음 목표, 넣은 돈과 운용 금액을 나눠 보여준다", () => {
  const { rerender } = render(<GrowthCard data={dataWith({ building: 1, rank: 2, equity: "34000.00", net_deposits: "30000.00" })} now={NOW} />);
  const card = screen.getByRole("region", { name: "회사 성장" });
  for (const text of ["사무실", "책임 대표", "한 층", "$34,000.00 / $50,000", "넣은 돈 $30,000.00", "운용 +$4,000.00"]) expect(card.textContent).toContain(text);
  expect(within(card).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("68");
  rerender(<GrowthCard data={dataWith({ equity: "26000.00", net_deposits: "30000.00" })} now={NOW} />);
  expect(card.textContent).toContain("운용 -$4,000.00");
});

test("이번 분기의 달마다 점수를 보여준다", () => {
  const data = companyData({ growth: growthData({ status: growthStatus({ closable_month: "2027-03-01" }),
    closings: [closing({ month: "2027-01-01", points_review: 0 })] }), company: { name: "나무투자", founded_at: "2027-01-01T00:00:00Z" } });
  render(<GrowthCard data={data} now={new Date("2027-04-03T00:00:00Z")} />);
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1월 70점", "2월 결산 없음", "3월 결산 전"]);
});

test("결산할 달이 있을 때만 결산하기가 보인다", () => {
  const { rerender } = render(<GrowthCard data={dataWith({ closable_month: "2026-12-01" })} now={NOW} />);
  expect(screen.getByRole("link", { name: "12월 결산하기" }).getAttribute("href")).toBe("#growth");
  rerender(<GrowthCard data={dataWith({})} now={NOW} />);
  expect(screen.queryByRole("link", { name: /결산하기/ })).toBeNull();
});

test("현재가가 오래된 종목이 있으면 자본금 화면으로 먼저 보낸다", () => {
  show({}, dataWith({ closable_month: "2026-12-01" }, { status: { ...held, positions: [position({ price_stale: true })] } }));
  expect(screen.getByRole("link", { name: "현재가 입력하러 가기" }).getAttribute("href")).toBe("#capital");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "12월 결산 마치기" }).disabled).toBe(true);
});

test("기록과 잔고가 다르면 차이를 보여주고 이유 칸을 연다", async () => {
  const user = userEvent.setup();
  const closeMonth = vi.fn(async () => done);
  show({ closeMonth }, dataWith({ closable_month: "2026-12-01" }, { status: held }));
  await type(user, "증권사 현금 (달러)", "9,000");
  await type(user, "AAPL 수량", "10.0");
  expect(screen.queryByLabelText("다른 이유")).toBeNull();
  await type(user, "AAPL 수량", "9");
  expect(screen.getByText(/AAPL: 앱 10주, 증권사 9주/)).toBeTruthy();
  await type(user, "다른 이유", "입고 중");
  await type(user, "한 달을 한 줄로 적으면", "차분했다");
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  await waitFor(() => expect(closeMonth).toHaveBeenCalledWith("2026-12-01",
    { cash: "9000", holdings: [{ ticker: "AAPL", quantity: "9" }], mismatch_note: "입고 중", note: "차분했다" }));
});

test("증권사에만 있는 종목도 적을 수 있다", async () => {
  const user = userEvent.setup();
  const closeMonth = vi.fn(async () => done);
  show({ closeMonth }, dataWith({ closable_month: "2026-12-01" }));
  await type(user, "증권사 현금 (달러)", "9000");
  await user.click(screen.getByRole("button", { name: "앱에 없는 종목 더하기" }));
  await type(user, "더한 종목 1 티커", "tsla");
  await type(user, "더한 종목 1 수량", "2");
  await type(user, "다른 이유", "선물 받음");
  await type(user, "한 달을 한 줄로 적으면", "x");
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  await waitFor(() => expect(closeMonth).toHaveBeenCalledWith("2026-12-01", expect.objectContaining({ holdings: [{ ticker: "TSLA", quantity: "2" }] })));
});

test("복기와 재발 방지책을 쓰고, 건너뛰면 받을 점수를 미리 알려준다", async () => {
  const user = userEvent.setup();
  const saveTradeReview = vi.fn(async () => {});
  const saveAccidentFollowup = vi.fn(async () => {});
  const trades = [tradeRow({ id: 7, kind: "sell" }), tradeRow({ id: 8, ticker: "NVDA", accident_codes: ["no_approval"], accident_note: "급해서" })];
  const { refresh } = show({ saveTradeReview, saveAccidentFollowup }, dataWith({ closable_month: "2026-12-01", to_review: [7], to_follow_up: [8] }, { trades }));
  expect(screen.getByText("지금 마치면 40점입니다. 남은 복기 1건과 재발 방지책 1건을 쓰면 100점입니다.")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("산 근거가 맞았나요?"), "일부만 맞았다");
  await user.selectOptions(screen.getByLabelText("매도 조건을 지켰나요?"), "지켰다");
  await user.selectOptions(screen.getByLabelText("가장 큰 교훈"), "너무 일찍 팔았다");
  await type(user, "다음에 바꿀 점", "조건을 적는다");
  await user.click(screen.getByRole("button", { name: "AAPL 복기 저장" }));
  await waitFor(() => expect(saveTradeReview).toHaveBeenCalledWith(7, { premise: "partly", followed_plan: true, tag: "sold_early", lesson: "조건을 적는다" }));
  await type(user, "NVDA 재발 방지책", "결재부터");
  await user.click(screen.getByRole("button", { name: "NVDA 재발 방지책 저장" }));
  await waitFor(() => expect(saveAccidentFollowup).toHaveBeenCalledWith(8, "결재부터"));
  expect(refresh).toHaveBeenCalledTimes(2);
});

test("복기의 고르는 칸을 비워 두면 저장할 수 없다", async () => {
  show({}, dataWith({ closable_month: "2026-12-01", to_review: [7] }, { trades: [tradeRow({ id: 7, kind: "sell" })] }));
  await type(userEvent.setup(), "다음에 바꿀 점", "x");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "AAPL 복기 저장" }).disabled).toBe(true);
});

test("결산을 마치면 점수 도장 세 개를 보여주고, 건물이 커졌으면 알려준다", async () => {
  const user = userEvent.setup();
  show({ closeMonth: vi.fn(async () => done) }, dataWith({ closable_month: "2026-12-01" }));
  await type(user, "증권사 현금 (달러)", "9000");
  await type(user, "한 달을 한 줄로 적으면", "x");
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  const stamps = await screen.findByRole("list", { name: "12월 결산 점수" });
  expect(within(stamps).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["결산40점", "복기30점", "사고 처리0점"]);
  expect(screen.getByText("12월은 70점입니다")).toBeTruthy();
  expect(screen.getByText(/건물이 사무실로 커졌습니다/)).toBeTruthy();
});

test("화면을 다시 열어도 쓰던 결산이 남아 있고, 마치면 지워진다", async () => {
  const user = userEvent.setup();
  const closeMonth = vi.fn(async () => done);
  const data = dataWith({ closable_month: "2026-12-01" }, { status: held });
  show({ closeMonth }, data);
  await type(user, "증권사 현금 (달러)", "9000");
  await type(user, "한 달을 한 줄로 적으면", "쓰던 글");
  cleanup();
  show({ closeMonth }, data);
  expect(screen.getByLabelText<HTMLInputElement>("한 달을 한 줄로 적으면").value).toBe("쓰던 글");
  await type(user, "AAPL 수량", "10");
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  await screen.findByText("12월은 70점입니다");
  cleanup();
  show({ closeMonth }, data);
  expect(screen.getByLabelText<HTMLInputElement>("한 달을 한 줄로 적으면").value).toBe("");
});

test("저장에 실패하면 내용이 남고 오류를 보여준다", async () => {
  const user = userEvent.setup();
  show({ closeMonth: vi.fn(async () => { throw { message: "stale_price", details: '{"tickers":["AAPL"]}' }; }) }, dataWith({ closable_month: "2026-12-01" }));
  await type(user, "증권사 현금 (달러)", "9000");
  await type(user, "한 달을 한 줄로 적으면", "남아야 할 글");
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  expect((await screen.findByRole("alert")).textContent).toContain("AAPL");
  expect(screen.getByLabelText<HTMLInputElement>("한 달을 한 줄로 적으면").value).toBe("남아야 할 글");
});

test("매매를 많이 했거나 돈을 벌었다고 축하하지 않는다", () => {
  const trades = Array.from({ length: 20 }, (_, i) => tradeRow({ id: i + 1 }));
  const { container } = show({}, dataWith({ equity: "90000.00" }, { trades }));
  expect(container.textContent).not.toMatch(/축하|대단|훌륭/);
});

test("성장 화면은 주소로 열리고 오피스 탭이 선택된 것으로 보인다", async () => {
  location.hash = "#growth";
  render(<Shell api={stubApi({ isSignedIn: async () => true, onSignedOut: () => () => {}, load: async () => companyData({ cashFlows: [flowRow()] }) })} />);
  await screen.findByRole("heading", { name: "회사 성장" });
  expect(within(screen.getByRole("navigation")).getByRole("link", { name: /오피스/ }).getAttribute("aria-current")).toBe("page");
  expect(within(screen.getByRole("navigation")).getAllByRole("link")).toHaveLength(5);
});

test("앱에 없던 종목을 기록하고 돌아오면 원래 칸으로 옮겨져 한 번만 보낸다", async () => {
  const user = userEvent.setup();
  const closeMonth = vi.fn(async () => done);
  show({}, dataWith({ closable_month: "2026-12-01" }));
  await type(user, "증권사 현금 (달러)", "9000");
  await type(user, "한 달을 한 줄로 적으면", "x");
  await user.click(screen.getByRole("button", { name: "앱에 없는 종목 더하기" }));
  await type(user, "더한 종목 1 티커", "tsla");
  await type(user, "더한 종목 1 수량", "2");
  cleanup();
  show({ closeMonth }, dataWith({ closable_month: "2026-12-01" }, { status: { ...held, positions: [position({ ticker: "TSLA", quantity: "2" })] } }));
  expect(screen.getByLabelText<HTMLInputElement>("TSLA 수량").value).toBe("2");
  expect(screen.queryByLabelText("다른 이유")).toBeNull();
  await user.click(screen.getByRole("button", { name: "12월 결산 마치기" }));
  await waitFor(() => expect(closeMonth).toHaveBeenCalledWith("2026-12-01", { cash: "9000", holdings: [{ ticker: "TSLA", quantity: "2" }], note: "x" }));
});

test("더한 종목은 뺄 수 있고, 이미 있는 종목을 더하면 위 칸에 적으라고 알려준다", async () => {
  const user = userEvent.setup();
  show({}, dataWith({ closable_month: "2026-12-01" }, { status: held }));
  for (const [label, value] of [["증권사 현금 (달러)", "9000"], ["AAPL 수량", "10"], ["한 달을 한 줄로 적으면", "x"]]) await type(user, label, value);
  await user.click(screen.getByRole("button", { name: "앱에 없는 종목 더하기" }));
  await type(user, "더한 종목 1 티커", "aapl");
  await type(user, "더한 종목 1 수량", "10");
  expect(screen.getByText("AAPL은(는) 위에 이미 칸이 있습니다. 더한 종목에서 빼 주세요.")).toBeTruthy();
  const finish = screen.getByRole<HTMLButtonElement>("button", { name: "12월 결산 마치기" });
  expect(finish.disabled).toBe(true);
  await user.click(screen.getByRole("button", { name: "더한 종목 1 빼기" }));
  expect(screen.queryByLabelText("더한 종목 1 티커")).toBeNull();
  expect(finish.disabled).toBe(false);
});

test("쓰던 복기와 재발 방지책도 화면을 다시 열면 남아 있고, 저장하면 지워진다", async () => {
  const user = userEvent.setup();
  const data = dataWith({ closable_month: "2026-12-01", to_review: [7], to_follow_up: [8] },
    { trades: [tradeRow({ id: 7, kind: "sell" }), tradeRow({ id: 8, ticker: "NVDA", accident_codes: ["no_approval"], accident_note: "급해서" })] });
  const saveAccidentFollowup = vi.fn(async () => {});
  show({}, data);
  await type(user, "다음에 바꿀 점", "쓰던 복기");
  await type(user, "NVDA 재발 방지책", "쓰던 방지책");
  cleanup();
  show({ saveAccidentFollowup }, data);
  expect(screen.getByLabelText<HTMLInputElement>("다음에 바꿀 점").value).toBe("쓰던 복기");
  await user.click(screen.getByRole("button", { name: "NVDA 재발 방지책 저장" }));
  await waitFor(() => expect(saveAccidentFollowup).toHaveBeenCalledWith(8, "쓰던 방지책"));
  cleanup();
  show({}, data);
  expect(screen.getByLabelText<HTMLInputElement>("NVDA 재발 방지책").value).toBe("");
});

test("결산할 달이 아니어도 남은 복기를 바로 쓸 수 있다", () => {
  show({}, dataWith({ to_review: [7] }, { trades: [tradeRow({ id: 7, kind: "sell" })] }));
  expect(screen.getByRole("button", { name: "AAPL 복기 저장" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /결산 마치기/ })).toBeNull();
});
