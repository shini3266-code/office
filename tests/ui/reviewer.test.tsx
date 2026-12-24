// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { BuyMemo, CompanyData } from "../../src/data/types";
import ApprovalRoom from "../../src/pages/approvals/ApprovalRoom";
import { aiReview, companyData, proposal, reviewerData, stubApi } from "./setup";

const READY = new Date("2026-12-25T00:00:00Z");
const open = async (data: Partial<CompanyData>, api: Partial<Api> = {}, now = READY) => {
  const user = userEvent.setup();
  render(<ApprovalRoom api={stubApi(api)} data={companyData({ proposals: [proposal()], ...data })} refresh={async () => {}} toast={() => {}} now={now} />);
  await user.click(within(screen.getByRole("list", { name: "결재 목록" })).getByRole("button"));
  return user;
};
const box = () => screen.getByRole("region", { name: "반대 심사역의 반론" });

test("반론 3개와 출처, 안내 문구가 승인 질문보다 위에 보인다", async () => {
  await open({ reviewer: reviewerData({}, [aiReview()]) });
  const items = within(box()).getAllByRole("listitem").filter((li) => li.parentElement?.className === "ai-points");
  expect(items.map((li) => li.querySelector("b")!.textContent)).toEqual(["이유 2와 3이 같은 말이다", "큰 고객 한 곳의 비중이 빠졌다", "매도 조건에 숫자가 없다"]);
  expect(items.map((li) => li.querySelector(".mini-badge")!.textContent)).toEqual(["사는 이유", "망할 이유", "매도 조건"]);
  const link = within(box()).getByRole("link", { name: "10-K 공시" });
  expect(link).toHaveProperty("href", "https://www.sec.gov/a");
  expect([link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["_blank", "noopener noreferrer"]);
  expect(link.parentElement!.textContent).toContain("원문 확인");
  expect(within(box()).getByRole("link", { name: "어느 기사" }).parentElement!.textContent).toContain("검색 결과로만 확인");
  expect(box().textContent).toContain("AI가 쓴 글이라 틀릴 수 있습니다. 승인은 대표가 합니다.");
  expect(box().compareDocumentPosition(screen.getByRole("textbox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("태그가 든 반론은 글자로만 보이고 https가 아닌 주소는 링크가 되지 않는다", async () => {
  const [a, b, c] = aiReview().points;
  const nasty = { ...a, claim: "<img src=x onerror=alert(1)>", sources: [{ title: "나쁜 글", url: "javascript:alert(1)", opened: true }, { title: "깨진 주소", url: "그냥 글", opened: false }] };
  await open({ reviewer: reviewerData({}, [aiReview({ points: [nasty, { ...b, sources: [] }, c] })]) });
  expect(within(box()).getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  expect(box().querySelector("img")).toBeNull();
  expect(within(box()).queryAllByRole("link")).toEqual([]);
  expect(box().textContent).toContain("나쁜 글");
});

test("반론이 없으면 이유를 말한다", async () => {
  for (const [status, text] of [
    [{}, "반대 심사역이 매일 저녁 8시 38분쯤 읽습니다."],
    [{ used: 10 }, "이번 달 심사 10건을 모두 썼습니다."],
    [{ has_pass: false, used: 10 }, "AI 심사역이 아직 출근하지 않았습니다."],
  ] as const) {
    await open({ reviewer: reviewerData(status) });
    expect(box().textContent).toContain(text);
    expect(within(box()).queryAllByRole("link").map((a) => a.getAttribute("href"))).toEqual("has_pass" in status ? ["#rules"] : []);
    cleanup();
  }
});

test("승인한 결재서와 매도 결재서에는 빈 안내를 붙이지 않는다", async () => {
  await open({ proposals: [proposal({ status: "approved", expires_at: "2026-12-31T00:00:00Z" })] });
  expect(screen.queryByRole("region", { name: "반대 심사역의 반론" })).toBeNull();
  cleanup();
  await open({ proposals: [proposal({ side: "sell", quantity: "1", draft: { side: "sell", ticker: "AAPL", company_name: "애플", quantity: "1", memo: { reason: "이유" } } })] });
  expect(screen.queryByRole("region", { name: "반대 심사역의 반론" })).toBeNull();
});

test("반론이 없어도 승인된다", async () => {
  const approveProposal = vi.fn(async () => {});
  const user = await open({}, { approveProposal });
  await user.type(screen.getByRole("textbox"), "네");
  await user.click(screen.getByRole("button", { name: "승인" }));
  expect(approveProposal).toHaveBeenCalledWith(proposal().id, "네");
});

test("고쳐 쓰는 화면에 마지막 반론이 보인다", async () => {
  await open({ proposals: [proposal({ status: "draft", submitted_at: null, ready_at: null })], reviewer: reviewerData({}, [aiReview()]) });
  expect(screen.getByRole("button", { name: /제출하고/ })).toBeTruthy();
  expect(box().textContent).toContain("이유 2와 3이 같은 말이다");
});

test("다시 제출하면 예전 반론은 지난 반론에 그때의 글과 함께 있다", async () => {
  const memo = { ...(proposal().draft.memo as BuyMemo), why_now: "예전에 쓴 이유" };
  const old = aiReview({ submitted_at: "2026-12-20T00:00:00Z", snapshot: { ...aiReview().snapshot, memo } });
  await open({ reviewer: reviewerData({}, [old]) });
  const past = within(box()).getByText("지난 반론", { exact: false }).closest("details")!;
  expect(past.open).toBe(false);
  expect(past.textContent).toContain("이유 2와 3이 같은 말이다");
  expect(past.textContent).toContain("예전에 쓴 이유");
  expect(box().textContent).toContain("반대 심사역이 매일 저녁 8시 38분쯤 읽습니다.");
});

test("다른 결재서의 반론은 섞이지 않는다", async () => {
  await open({ reviewer: reviewerData({}, [aiReview({ proposal_id: "22222222-2222-4222-8222-222222222222" })]) });
  expect(box().textContent).not.toContain("이유 2와 3이 같은 말이다");
});
