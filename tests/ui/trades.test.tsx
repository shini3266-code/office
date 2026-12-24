// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import { backupFile } from "../../src/data/backup";
import type { CompanyData } from "../../src/data/types";
import Capital from "../../src/pages/Capital";
import Trades from "../../src/pages/Trades";
import { companyData, position, proposal, stubApi, tradeRow } from "./setup";

const NOW = new Date("2026-12-25T00:00:00Z");
const show = (Page: typeof Trades | typeof Capital, api: Partial<Api>, data: Partial<CompanyData> = {}) => {
  const refresh = vi.fn(async () => {});
  const toast = vi.fn();
  render(<Page api={stubApi(api)} data={companyData(data)} refresh={refresh} toast={toast} now={NOW} />);
  return { refresh, toast };
};
const approved = proposal({ status: "approved", expires_at: "2026-12-31T00:00:00Z" });
const withPosition = (over = {}) => ({ ...companyData().status, positions: [position(over)] });
const type = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, text);
};

test("승인된 결재서를 고르면 종목이 채워지고 바꿀 수 없다", async () => {
  const user = userEvent.setup();
  const recordTrade = vi.fn(async (_t: object, _id: string) => ({ accident_codes: [] }));
  show(Trades, { recordTrade }, { proposals: [approved] });
  await user.selectOptions(screen.getByLabelText("연결할 결재서"), approved.id);
  const ticker = screen.getByLabelText<HTMLInputElement>("티커");
  expect([ticker.value, ticker.readOnly]).toEqual(["AAPL", true]);
  await type(user, "수량", "5");
  await type(user, "체결 단가 (달러)", "199.5");
  await type(user, "적용 환율 (원)", "1,400");
  await user.click(screen.getByRole("button", { name: "매매 저장" }));
  await waitFor(() => expect(recordTrade).toHaveBeenCalledOnce());
  expect(recordTrade.mock.calls[0][0]).toMatchObject({
    kind: "buy", proposal_id: approved.id, ticker: "AAPL", quantity: "5", price: "199.5", fx_rate: "1400", trade_date: "2026-12-24" });
});

test("결재 없는 매매는 담담하게 사유를 묻고 고마워한다", async () => {
  const user = userEvent.setup();
  const { toast } = show(Trades, { recordTrade: vi.fn(async () => ({ accident_codes: ["no_approval" as const] })) });
  await user.selectOptions(screen.getByLabelText("연결할 결재서"), "결재 없이 매매");
  await type(user, "티커", "NVDA");
  await type(user, "수량", "1");
  await type(user, "체결 단가 (달러)", "100");
  await type(user, "사유 한 줄", "급등해서 따라 샀다");
  await user.click(screen.getByRole("button", { name: "매매 저장" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith("기록해 주셔서 다행입니다"));
});

test("결재 범위를 벗어난 매매면 무엇이 벗어났는지 알려주고 사유를 받아 저장한다", async () => {
  const user = userEvent.setup();
  const recordTrade = vi.fn(async (_t: object, _id: string) => ({ accident_codes: ["over_price" as const] }))
    .mockRejectedValueOnce({ message: "incomplete", details: '{"fields":["accident_note"],"accident_codes":["over_price"]}' });
  show(Trades, { recordTrade }, { proposals: [approved] });
  await user.selectOptions(screen.getByLabelText("연결할 결재서"), approved.id);
  await type(user, "수량", "1");
  await type(user, "체결 단가 (달러)", "250");
  await user.click(screen.getByRole("button", { name: "매매 저장" }));
  expect(await screen.findByText(/최고 단가보다 비싸게 샀습니다/)).toBeTruthy();
  await type(user, "사유 한 줄", "시장가로 눌렀다");
  await user.click(screen.getByRole("button", { name: "매매 저장" }));
  await waitFor(() => expect(recordTrade).toHaveBeenCalledTimes(2));
  expect(recordTrade.mock.calls[1][0]).toMatchObject({ accident_note: "시장가로 눌렀다" });
});

test("연결이 끊겨 다시 눌러도 요청 번호가 같고, 두 번 눌러도 한 번만 보낸다", async () => {
  const user = userEvent.setup();
  let release = () => {};
  const recordTrade = vi.fn((_t: object, _id: string) => new Promise<{ accident_codes: [] }>((ok) => { release = () => ok({ accident_codes: [] }); }));
  recordTrade.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  show(Trades, { recordTrade }, { proposals: [approved] });
  await user.selectOptions(screen.getByLabelText("연결할 결재서"), approved.id);
  await type(user, "수량", "1");
  await type(user, "체결 단가 (달러)", "100");
  const save = screen.getByRole("button", { name: "매매 저장" });
  await user.click(save);
  await screen.findByRole("alert");
  await user.dblClick(save);
  expect(recordTrade).toHaveBeenCalledTimes(2);
  expect(recordTrade.mock.calls[0][1]).toBe(recordTrade.mock.calls[1][1]);
  release();
  await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("수량").value).toBe(""));
});

test("사고는 표시하고, 매매를 취소하려면 사유가 필요하다", async () => {
  const user = userEvent.setup();
  const cancelTrade = vi.fn(async () => {});
  show(Trades, { cancelTrade }, { trades: [tradeRow({ id: 7, accident_codes: ["no_approval"], accident_note: "급했다" })] });
  const row = within(screen.getByRole("list", { name: "매매 내역" })).getByRole("listitem");
  expect(row.textContent).toContain("사고");
  expect(row.textContent).toContain("결재 없이 매매했습니다");
  await user.click(within(row).getByRole("button", { name: "취소하기" }));
  const confirm = within(row).getByRole<HTMLButtonElement>("button", { name: "기록 취소" });
  expect(confirm.disabled).toBe(true);
  await user.type(within(row).getByLabelText("취소 사유"), "잘못 입력");
  await user.click(confirm);
  await waitFor(() => expect(cancelTrade).toHaveBeenCalledWith(7, "잘못 입력"));
});

test("분할은 비율로 미리 계산한 현재가를 채워 준다", async () => {
  const user = userEvent.setup();
  const recordSplit = vi.fn(async (_s: object, _id: string) => {});
  show(Trades, { recordSplit }, { status: withPosition() });
  await user.click(screen.getByText("주식 분할·병합"));
  await user.selectOptions(screen.getByLabelText("분할한 종목"), "AAPL");
  await type(user, "분할 전 주식 수", "1");
  await type(user, "분할 후 주식 수", "10");
  expect(screen.getByLabelText<HTMLInputElement>("분할 후 현재가 (달러)").value).toBe("10");
  await user.click(screen.getByRole("button", { name: "분할 저장" }));
  await waitFor(() => expect(recordSplit.mock.calls[0][0]).toMatchObject({ ticker: "AAPL", newShares: 10, oldShares: 1, price: "10" }));
});

test("현재가가 50% 넘게 바뀌면 한 번 더 확인한다", async () => {
  const user = userEvent.setup();
  const recordPrices = vi.fn(async (_p: object, _d: string, _id: string) => {});
  show(Capital, { recordPrices }, { status: withPosition() });
  await type(user, "AAPL 현재가 (달러)", "1000");
  await user.click(screen.getByRole("button", { name: "현재가 저장" }));
  expect(screen.getByRole("alert").textContent).toContain("정말 맞나요?");
  expect(recordPrices).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "맞습니다, 저장" }));
  await waitFor(() => expect(recordPrices).toHaveBeenCalledWith([{ ticker: "AAPL", price: "1000" }], "2026-12-24", expect.any(String)));
});

test("한도를 넘은 종목은 위반이 아니라 알림으로 보인다", () => {
  show(Capital, {}, { status: withPosition({ over_limit: true, weight_pct: "12.00" }) });
  expect(screen.getByText(/주가 상승으로 한도 초과/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("위반");
});

test("원화 평가액에는 환율 날짜를 붙인다", () => {
  show(Capital, {}, { status: { ...companyData().status, equity_krw: "14000000", fx_rate: "1400", fx_date: "2026-12-20" } });
  expect(screen.getByText(/14,000,000원/).textContent).toContain("2026-12-20 환율 1,400원");
});

test("매수가 멈추면 원인 점검서를 쓸 수 있다", async () => {
  const user = userEvent.setup();
  const fileDrawdownReview = vi.fn(async () => {});
  show(Capital, { fileDrawdownReview }, { status: { ...companyData().status, drawdown_pct: "16.20", buy_blocked: true } });
  await type(user, "무엇이 문제였나요?", "한 종목에 몰았다");
  await user.click(screen.getByRole("button", { name: "점검서 제출" }));
  await waitFor(() => expect(fileDrawdownReview).toHaveBeenCalledWith("한 종목에 몰았다"));
});

test("매도 조건이 없는 보유 종목에는 보유 메모를 쓰게 한다", async () => {
  const user = userEvent.setup();
  const saveHoldingMemo = vi.fn(async () => {});
  show(Capital, { saveHoldingMemo }, { status: withPosition() });
  await user.click(screen.getByText("AAPL 보유 메모 쓰기"));
  for (const n of [1, 2, 3]) await type(user, `보유 이유 ${n}`, `이유${n}`);
  await type(user, "매도 조건", "배당 중단");
  await user.click(screen.getByRole("button", { name: "보유 메모 저장" }));
  await waitFor(() => expect(saveHoldingMemo).toHaveBeenCalledWith("AAPL",
    { reasons: ["이유1", "이유2", "이유3"], exit_conditions: [{ id: "c1", text: "배당 중단" }] }));
  expect(screen.queryByRole("alert")).toBeNull(); // 바깥의 현재가 저장까지 눌리면 안 된다
});

test("고친 현재가만 저장해 오래된 값이 새 값으로 둔갑하지 않는다", async () => {
  const user = userEvent.setup();
  const recordPrices = vi.fn(async (_p: object, _d: string, _id: string) => {});
  show(Capital, { recordPrices }, { status: { ...companyData().status, positions: [position(), position({ ticker: "MSFT", price_stale: true })] } });
  await user.click(screen.getByRole("button", { name: "현재가 저장" }));
  expect((await screen.findByRole("alert")).textContent).toContain("새 현재가를 입력해 주세요");
  await type(user, "AAPL 현재가 (달러)", "101");
  await user.click(screen.getByRole("button", { name: "현재가 저장" }));
  await waitFor(() => expect(recordPrices.mock.calls[0]?.[0]).toEqual([{ ticker: "AAPL", price: "101" }]));
});

test("원화를 환전해 입금하면 환율을 계산해 보낸다", async () => {
  const user = userEvent.setup();
  const recordCashFlow = vi.fn(async (_f: object, _id: string) => {});
  show(Capital, { recordCashFlow });
  await type(user, "금액 (달러)", "1,000");
  await type(user, "원화 금액 (선택)", "1,400,000");
  await type(user, "환전 수수료 (달러, 선택)", "2.5");
  await user.click(screen.getByRole("button", { name: "자금 저장" }));
  await waitFor(() => expect(recordCashFlow.mock.calls[0][0]).toEqual({
    kind: "deposit", usd_amount: "1000", krw_amount: "1400000", fx_rate: "1400", fee_usd: "2.5", occurred_on: "2026-12-25" }));
});

test("백업 파일 이름은 한국 날짜이고 내용은 그대로 담긴다", async () => {
  const b = { format: 1 as const, exported_at: "2026-12-24T16:00:00Z", tables: { trades: [{ id: 1 }] } };
  const { name, blob } = backupFile(b);
  expect(name).toBe("office-backup-2026-12-25.json");
  const text = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob); });
  expect(JSON.parse(text as string)).toEqual(b);
});
