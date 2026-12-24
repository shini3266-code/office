// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { CompanyData, Draft } from "../../src/data/types";
import ApprovalRoom from "../../src/pages/approvals/ApprovalRoom";
import { displayState, emptyDraft, missingFields, review } from "../../src/pages/approvals/state";
import { keepLocal } from "../../src/pages/approvals/drafts";
import { companyData, position, proposal, stubApi } from "./setup";

const NOW = new Date("2026-12-25T00:00:00Z");
const show = (api: Partial<Api>, data: Partial<CompanyData> = {}, now = NOW) => {
  const refresh = vi.fn(async () => {});
  const ui = <ApprovalRoom api={stubApi(api)} data={companyData(data)} refresh={refresh} toast={() => {}} now={now} />;
  return { refresh, ui, ...render(ui) };
};
const SAVED = "2026-12-25T00:00:01Z";
const full = proposal().draft;

test("상태 이름은 시각에 따라 바뀐다", () => {
  const p = proposal();
  expect(displayState(p, new Date("2026-12-24T23:59:59Z"))).toBe("숙성 중");
  expect(displayState(p, new Date("2026-12-25T00:00:00Z"))).toBe("승인 가능");
  const a = proposal({ status: "approved", expires_at: "2026-12-31T00:00:00Z" });
  expect(displayState(a, NOW)).toBe("승인됨");
  expect(displayState(a, new Date("2026-12-31T00:00:00Z"))).toBe("만료");
  expect(["draft", "filled", "rejected", "withdrawn"].map((status) => displayState(proposal({ status: status as never }), NOW)))
    .toEqual(["작성 중", "체결 완료", "반려", "철회"]);
});

test("빈 결재서는 모든 칸을, 다 채운 결재서는 아무것도 짚지 않는다", () => {
  expect(missingFields(emptyDraft("buy"))).toEqual(["ticker", "company_name", "amount_usd", "max_price_usd", "reasons", "why_now",
    "why_price", "why_size", "bear_cases", "exit_conditions", "worst_loss_usd", "worst_impact", "no_debt", "understand"]);
  expect(missingFields(full)).toEqual([]);
  expect(missingFields(emptyDraft("sell"))).toEqual(["ticker", "company_name", "quantity", "reason"]);
});

test("빈칸은 담당 임원이 짚어 준다", () => {
  const draft: Draft = { ...full, memo: { ...full.memo, bear_cases: full.memo.bear_cases!.slice(0, 2).concat({ risk: "규제", answer: "" }) } };
  expect(review(draft)).toEqual([{ officer: "반대 심사역", field: "bear_cases", text: "망할 이유와 답변이 1개 더 필요합니다." }]);
});

test("결재서를 쓰고 제출하면 저장한 뒤 제출한다", async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  const saveDraft = vi.fn(async (_id: string, _d: Draft) => { calls.push("save"); return SAVED; });
  const { refresh } = show({ saveDraft, submitProposal: vi.fn(async () => { calls.push("submit"); }) });
  await user.click(screen.getByRole("button", { name: "매수 결재서 쓰기" }));
  const type = async (label: string, text: string) => user.type(screen.getByLabelText(label), text);
  await type("티커", "aapl");
  await type("회사 이름", "애플");
  await type("금액 (달러)", "1,000");
  await type("최고 매수 단가 (달러)", "200");
  for (const n of [1, 2, 3]) {
    await type(`사는 이유 ${n}`, "이유");
    await type(`망할 이유 ${n}`, "위험");
    await type(`${n}번에 대한 답변`, "답");
  }
  await type("왜 지금인가요?", "하락");
  await type("왜 이 가격인가요?", "저평가");
  await type("왜 이 비중인가요?", "처음");
  await type("틀렸다고 인정할 조건 1", "매출 감소");
  await type("최악의 경우 손실액 (달러)", "500");
  await type("회사가 받을 타격", "5% 감소");
  await user.click(screen.getByLabelText(/빌린 돈이 아닙니다/));
  await user.click(screen.getByLabelText(/설명할 수 있습니다/));
  await user.click(screen.getByRole("button", { name: "제출하고 24시간 숙성" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(calls.slice(-2)).toEqual(["save", "submit"]);
  expect(saveDraft.mock.lastCall![1]).toMatchObject({ ticker: "AAPL", amount_usd: "1000", memo: { no_debt: true, exit_conditions: [{ text: "매출 감소" }] } });
}, 30_000);

test("빈칸이 있으면 제출하지 않고 임원의 지적을 보여준다", async () => {
  const user = userEvent.setup();
  show({ saveDraft: vi.fn(async () => SAVED) });
  await user.click(screen.getByRole("button", { name: "매수 결재서 쓰기" }));
  await user.click(screen.getByRole("button", { name: "제출하고 24시간 숙성" }));
  const notes = screen.getByRole("region", { name: "임원 검토 의견" });
  expect(notes.textContent).toContain("반대 심사역");
  expect(notes.textContent).toContain("망할 이유와 답변이 3개 더 필요합니다");
});

test("승인 전에 전문과 마지막 질문을 보여주고, 답해야 승인할 수 있다", async () => {
  const user = userEvent.setup();
  const approveProposal = vi.fn(async () => {});
  show({ approveProposal }, { proposals: [proposal()] });
  await user.click(screen.getByRole("button", { name: /AAPL/ }));
  for (const text of ["이유 하나", "위험 3", "답 3", "매출 감소", "5% 감소"]) expect(screen.getByText(new RegExp(text))).toBeTruthy();
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "승인" });
  expect(button.disabled).toBe(true);
  await user.type(screen.getByLabelText("직원이 이 근거로 회사 돈을 쓰겠다고 하면 결재해 줄까?"), "네");
  await user.click(button);
  await waitFor(() => expect(approveProposal).toHaveBeenCalledWith(proposal().id, "네"));
});

test("숙성 중에는 승인 버튼이 없고 남은 시간을 보여준다", async () => {
  const user = userEvent.setup();
  show({}, { proposals: [proposal()] }, new Date("2026-12-24T22:30:00Z"));
  await user.click(screen.getByRole("button", { name: /AAPL/ }));
  expect(screen.getByText(/1시간 30분 남았습니다/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "승인" })).toBeNull();
});

test("승인 가능, 숙성 중, 작성 중, 지난 결재 순서로 보인다", () => {
  const p = (id: string, over = {}) => proposal({ id, ticker: id, ...over });
  show({}, { proposals: [
    p("DONE", { status: "filled" }), p("DRAFT", { status: "draft", draft: { ...full, ticker: "DRAFT" } }),
    p("WAIT", { ready_at: "2026-12-26T00:00:00Z" }), p("OK", { status: "approved", expires_at: "2026-12-30T00:00:00Z" }), p("READY"),
  ] });
  const names = within(screen.getByRole("list", { name: "결재 목록" })).getAllByRole("button").map((b) => /READY|OK|WAIT|DRAFT|DONE/.exec(b.textContent!)![0]);
  expect(names).toEqual(["READY", "OK", "WAIT", "DRAFT", "DONE"]);
});

test("저장에 실패하면 입력이 남고 저장됨으로 표시하지 않는다", async () => {
  vi.useFakeTimers();
  try {
    show({ saveDraft: vi.fn(async () => { throw new TypeError("Failed to fetch"); }) });
    fireEvent.click(screen.getByRole("button", { name: "매수 결재서 쓰기" }));
    fireEvent.change(screen.getByLabelText("티커"), { target: { value: "MSFT" } });
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(screen.getByText(/저장하지 못했습니다/)).toBeTruthy();
    expect(screen.queryByText(/저장됨/)).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("티커").value).toBe("MSFT");
  } finally { vi.useRealTimers(); }
});

test("로그인이 풀려도 쓰던 글이 돌아온다", async () => {
  vi.useFakeTimers();
  try {
    const { unmount, ui } = show({ saveDraft: vi.fn(async () => { throw { message: "not_signed_in" }; }) });
    fireEvent.click(screen.getByRole("button", { name: "매수 결재서 쓰기" }));
    fireEvent.change(screen.getByLabelText("티커"), { target: { value: "MSFT" } });
    await act(() => vi.advanceTimersByTimeAsync(1100));
    unmount();
    render(ui);
    fireEvent.click(screen.getByRole("button", { name: /MSFT/ }));
    expect(screen.getByLabelText<HTMLInputElement>("티커").value).toBe("MSFT");
  } finally { vi.useRealTimers(); }
});

test("매도 조건을 고르면 바로 승인할 수 있다고 알려준다", async () => {
  const user = userEvent.setup();
  const status = { ...companyData().status, positions: [position()], exit_conditions: { AAPL: [{ id: "p:c1", text: "매출 감소" }] } };
  const saveDraft = vi.fn(async (_id: string, _d: Draft) => SAVED);
  show({ saveDraft, submitProposal: vi.fn(async () => {}) }, { status });
  await user.click(screen.getByRole("button", { name: "매도 결재서 쓰기" }));
  await user.selectOptions(screen.getByLabelText("보유 종목"), "AAPL");
  await user.type(screen.getByLabelText("수량"), "10");
  await user.type(screen.getByLabelText("파는 이유와 근거"), "두 분기 연속 감소");
  expect(screen.getByRole("button", { name: "제출하고 24시간 숙성" })).toBeTruthy();
  await user.click(screen.getByLabelText("매출 감소"));
  await user.click(screen.getByRole("button", { name: "제출 (바로 승인 가능)" }));
  await waitFor(() => expect(saveDraft.mock.lastCall![1]).toMatchObject({ side: "sell", ticker: "AAPL", quantity: "10", exit_condition_id: "p:c1" }));
});

test("보유 종목이 없으면 매도 결재서를 쓸 수 없다", () => {
  show({});
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "매도 결재서 쓰기" }).disabled).toBe(true);
});

const draftOf = (ticker: string, updated_at: string) => proposal({ status: "draft", ticker: null, draft: { ...full, ticker }, updated_at });

test("다른 기기에서 더 고친 글이 있으면 덮어쓰지 않고 고르게 한다", async () => {
  const user = userEvent.setup();
  const server = draftOf("NEWER", "2026-12-24T12:00:00Z");
  keepLocal(server.id, { ...full, ticker: "OLDER" }, "2026-12-24T09:00:00Z");
  show({}, { proposals: [server] });
  await user.click(screen.getByRole("button", { name: /작성 중/ }));
  expect(screen.queryByLabelText("티커")).toBeNull();
  await user.click(screen.getByRole("button", { name: "서버의 글로 이어 쓰기" }));
  expect(screen.getByLabelText<HTMLInputElement>("티커").value).toBe("NEWER");
});

test("이 기기의 글을 고르면 그 글로 이어 쓴다. 서버 글이 그대로면 묻지 않는다", async () => {
  const user = userEvent.setup();
  const server = draftOf("NEWER", "2026-12-24T12:00:00Z");
  keepLocal(server.id, { ...full, ticker: "OLDER" }, "2026-12-24T09:00:00Z");
  const { unmount } = show({}, { proposals: [server] });
  await user.click(screen.getByRole("button", { name: /작성 중/ }));
  await user.click(screen.getByRole("button", { name: "이 기기의 글로 이어 쓰기" }));
  expect(screen.getByLabelText<HTMLInputElement>("티커").value).toBe("OLDER");
  unmount();
  keepLocal(server.id, { ...full, ticker: "MINE" }, server.updated_at);
  show({}, { proposals: [server] });
  await user.click(screen.getByRole("button", { name: /작성 중/ }));
  expect(screen.getByLabelText<HTMLInputElement>("티커").value).toBe("MINE");
});

test("쓰던 결재서는 한 번 더 확인하고 버린다", async () => {
  const user = userEvent.setup();
  const closeProposal = vi.fn(async () => {});
  const p = draftOf("AAPL", "2026-12-24T12:00:00Z");
  const { unmount } = show({ closeProposal }, { proposals: [p] });
  await user.click(screen.getByRole("button", { name: /작성 중/ }));
  await user.click(screen.getByRole("button", { name: "결재서 버리기" }));
  expect(closeProposal).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "정말 버리기" }));
  await waitFor(() => expect(closeProposal).toHaveBeenCalledWith(p.id, "withdraw", expect.any(String)));
  unmount();

  keepLocal("local-only", { ...full, ticker: "TEMP" }, null); // 서버에 간 적 없는 글은 이 기기에서만 지운다
  show({});
  await user.click(screen.getByRole("button", { name: /TEMP/ }));
  await user.click(screen.getByRole("button", { name: "결재서 버리기" }));
  await user.click(screen.getByRole("button", { name: "정말 버리기" }));
  expect(await screen.findByText(/대기 중인 결재가 없습니다/)).toBeTruthy();
});

test("매도를 승인할 때 어떤 매도 조건을 골랐는지 보여준다", async () => {
  const user = userEvent.setup();
  const buy = proposal({ id: "buy-1", status: "filled" });
  const sell = proposal({ id: "sell-1", side: "sell", quantity: "5", exit_condition_id: "buy-1:c1",
    draft: { side: "sell", ticker: "AAPL", company_name: "애플", quantity: "5", exit_condition_id: "buy-1:c1", memo: { reason: "두 분기 감소" } } });
  show({}, { proposals: [buy, sell] });
  await user.click(screen.getByRole("button", { name: /승인 가능/ }));
  expect(screen.getByText("매출 감소")).toBeTruthy();
});
