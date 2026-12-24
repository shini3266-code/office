// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { companyData, stubApi } from "./setup";
import { isRuleWindow, nextRuleWindow } from "../../src/data/time";
import Founding from "../../src/pages/Founding";
import Rulebook from "../../src/pages/Rulebook";
import Shell from "../../src/Shell";

// 캔버스는 jsdom에서 그릴 수 없다. 실제 화면은 e2e에서 확인한다.
vi.mock("../../src/game/OfficeWorld", () => ({ default: () => null }));

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("회사 이름"), "나무투자");
  await user.type(screen.getByLabelText("시작 현금 (달러)"), "10,000");
  await user.type(screen.getByLabelText("환전에 쓴 원화 (선택)"), "13500000");
  await user.click(screen.getByRole("button", { name: "보유 종목 추가" }));
  const row = within(screen.getByRole("group", { name: "보유 종목 1" }));
  await user.type(row.getByLabelText("티커"), "aapl");
  await user.type(row.getByLabelText("수량"), "3");
  await user.type(row.getByLabelText("평균 단가 (달러)"), "150");
  await user.type(row.getByLabelText("현재가 (달러)"), "200");
}

test("창업하면 사규, 현금, 승계 종목을 차례로 저장한다", async () => {
  const user = userEvent.setup();
  const order: string[] = [];
  const api = stubApi({
    foundCompany: vi.fn(async () => { order.push("found"); }),
    recordCashFlow: vi.fn(async () => { order.push("cash"); }),
    recordInherited: vi.fn(async () => { order.push("inherited"); }),
  });
  const onDone = vi.fn();
  render(<Founding api={api} founded={false} onDone={onDone} />);
  await fill(user);
  await user.click(screen.getByRole("button", { name: "창업하기" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(order).toEqual(["found", "cash", "inherited"]);
  expect(api.foundCompany).toHaveBeenCalledWith("나무투자", {
    max_position_pct: "10", maturation_hours: "24", drawdown_pct: "15", approval_valid_days: "7", price_valid_days: "7" });
  expect(api.recordCashFlow).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "deposit", usd_amount: "10000", krw_amount: "13500000" }), expect.any(String));
  expect(api.recordInherited).toHaveBeenCalledWith(
    [{ ticker: "AAPL", quantity: "3", avg_cost: "150", price: "200" }], expect.any(String));
});

test("창업 중간에 실패하면 남은 단계부터 이어 간다", async () => {
  const user = userEvent.setup();
  const recordCashFlow = vi.fn(async (_flow: object, _id: string) => {}).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const api = stubApi({ foundCompany: vi.fn(async () => {}), recordCashFlow, recordInherited: vi.fn(async () => {}) });
  const onDone = vi.fn();
  render(<Founding api={api} founded={false} onDone={onDone} />);
  await fill(user);
  await user.click(screen.getByRole("button", { name: "창업하기" }));
  expect((await screen.findByRole("alert")).textContent).toContain("연결");
  await user.click(screen.getByRole("button", { name: "창업하기" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(api.foundCompany).toHaveBeenCalledTimes(1);
  expect(recordCashFlow.mock.calls[0][1]).toBe(recordCashFlow.mock.calls[1][1]);
});

test("현금도 보유 종목도 없으면 창업할 수 없다", async () => {
  const user = userEvent.setup();
  render(<Founding api={stubApi()} founded={false} onDone={() => {}} />);
  await user.type(screen.getByLabelText("회사 이름"), "나무투자");
  await user.click(screen.getByRole("button", { name: "창업하기" }));
  expect(screen.getByRole("alert").textContent).toContain("시작 현금이나 보유 종목");
});

test("개정 기간은 분기 첫 7일이다 (한국 시각)", () => {
  expect(isRuleWindow(new Date("2026-12-31T14:59:59Z"))).toBe(false);
  expect(isRuleWindow(new Date("2026-12-31T15:00:00Z"))).toBe(true);
  expect(isRuleWindow(new Date("2027-01-07T15:00:00Z"))).toBe(false);
  expect(nextRuleWindow(new Date("2026-12-24T00:00:00Z"))).toBe("2027년 1월 1일");
  expect(nextRuleWindow(new Date("2027-01-10T00:00:00Z"))).toBe("2027년 4월 1일");
});

test("사규집은 개정 기간이 아니면 다음 날짜를 알려주고 고칠 수 없다", () => {
  const ctx = { api: stubApi(), data: companyData(), refresh: async () => {}, toast: () => {} };
  const { rerender } = render(<Rulebook {...ctx} now={new Date("2026-12-24T00:00:00Z")} />);
  expect(screen.getByText(/다음 개정 가능일은 2027년 1월 1일/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "사규 개정" })).toBeNull();
  expect(screen.getByText("공매도 금지")).toBeTruthy();
  rerender(<Rulebook {...ctx} now={new Date("2027-01-02T00:00:00Z")} />);
  expect(screen.getByRole("button", { name: "사규 개정" })).toBeTruthy();
});

test("로그인 → 창업 전이면 창업 화면, 창업 뒤에는 회사 화면", async () => {
  const user = userEvent.setup();
  let signedIn = false;
  let data = null as ReturnType<typeof companyData> | null;
  const api = stubApi({
    isSignedIn: async () => signedIn,
    signIn: vi.fn(async () => { signedIn = true; }),
    load: async () => data,
    foundCompany: async () => {},
    recordCashFlow: async () => { data = companyData({ cashFlows: [{ id: 1 } as never] }); },
    onSignedOut: () => () => {},
  });
  location.hash = "#rules";
  render(<Shell api={api} />);
  await user.type(await screen.findByLabelText("이메일"), "me@example.com");
  await user.type(screen.getByLabelText("비밀번호"), "secret");
  await user.click(screen.getByRole("button", { name: "출근하기" }));
  await user.type(await screen.findByLabelText("회사 이름"), "나무투자");
  await user.type(screen.getByLabelText("시작 현금 (달러)"), "100");
  await user.click(screen.getByRole("button", { name: "창업하기" }));
  expect(await screen.findByRole("link", { name: /사규집/ })).toBeTruthy();
});

test("로그인이 풀린 채 열리면 다시 로그인할 수 있다", async () => {
  const user = userEvent.setup();
  render(<Shell api={stubApi({
    isSignedIn: async () => true, load: async () => { throw { code: "PGRST301", message: "JWT expired" }; },
    signOut: async () => { throw new TypeError("Failed to fetch"); }, onSignedOut: () => () => {},
  })} />);
  await user.click(await screen.findByRole("button", { name: "다시 로그인" }));
  expect(await screen.findByLabelText("이메일")).toBeTruthy();
});
