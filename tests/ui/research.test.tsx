// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Api } from "../../src/data/api";
import type { CompanyData, ResearchRequest } from "../../src/data/types";
import ApprovalRoom from "../../src/pages/approvals/ApprovalRoom";
import { companyData, proposal, reportedRequest, researchData, reviewerData, stubApi, waitingRequest } from "./setup";

const NOW = new Date("2026-12-25T00:00:00Z"); // 서울 09:00
const show = (data: Partial<CompanyData> = {}, api: Partial<Api> = {}, now = NOW) => {
  const refresh = vi.fn(async () => {});
  render(<ApprovalRoom api={stubApi(api)} data={companyData(data)} refresh={refresh} toast={() => {}} now={now} />);
  return { user: userEvent.setup(), refresh };
};
const desk = () => screen.getByRole("region", { name: "조사 의뢰" });
const read = async (request: ResearchRequest, data: Partial<CompanyData> = {}, now = NOW) => {
  const got = show({ research: researchData([request]), ...data }, {}, now);
  await got.user.click(within(desk()).getByRole("button", { name: new RegExp(`자료.*${request.ticker}`) }));
  return got;
};
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

test("티커와 회사 이름, 궁금한 점을 적어 맡긴다. 실패하고 다시 누르면 같은 번호를 쓴다", async () => {
  const requestResearch = vi.fn<Api["requestResearch"]>().mockRejectedValueOnce({ message: "Failed to fetch" }).mockResolvedValue();
  const { user, refresh } = show({}, { requestResearch });
  const go = () => screen.getByRole<HTMLButtonElement>("button", { name: "조사 맡기기" });
  await user.type(input("티커"), " cost ");
  expect(go().disabled).toBe(true);
  await user.type(input("회사 이름"), "코스트코");
  await user.type(input("궁금한 점 (선택)"), "회원비는?");
  expect(desk().textContent).toContain("궁금한 점은 Claude로 전달됩니다. 금액은 적지 마세요.");
  await user.click(go());
  expect(within(desk()).getByRole("alert")).toBeTruthy();
  expect(input("티커").value).toBe(" cost ");
  await user.click(go());
  const [first, second] = requestResearch.mock.calls;
  expect(second).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/), "COST", "코스트코", "회원비는?"]);
  expect(first).toEqual(second);
  expect([input("티커").value, input("회사 이름").value, input("궁금한 점 (선택)").value]).toEqual(["", "", ""]);
  expect(refresh).toHaveBeenCalledTimes(2); // 답만 못 받고 저장됐을 수 있어 실패해도 목록을 다시 읽는다
});

test("답을 못 받은 의뢰를 취소한 뒤 같은 글로 맡기면 새 의뢰가 된다", async () => {
  const requestResearch = vi.fn<Api["requestResearch"]>().mockRejectedValueOnce({ message: "Failed to fetch" }).mockResolvedValue();
  const { user } = show({ research: researchData([waitingRequest()]) }, { requestResearch, cancelResearch: async () => {} });
  await user.type(input("티커"), "COST");
  await user.type(input("회사 이름"), "코스트코");
  await user.click(screen.getByRole("button", { name: "조사 맡기기" }));
  await user.click(within(desk()).getByRole("button", { name: "COST 의뢰 취소" }));
  await user.click(within(desk()).getByRole("button", { name: "COST 의뢰 정말 취소" }));
  await user.click(screen.getByRole("button", { name: "조사 맡기기" }));
  const [first, second] = requestResearch.mock.calls;
  expect(second[0]).not.toBe(first[0]);
});

test("기다리는 의뢰는 언제 조사하는지 알려 준다", () => {
  const three = ["CC", "BB", "AA"].map((ticker, i) => waitingRequest({ id: `${i}`, ticker, created_at: `2026-12-2${3 - i}T00:00:00Z` })); // AA가 가장 먼저
  const cases: [string, Parameters<typeof researchData>[1], boolean, string, Record<string, string>][] = [
    ["저녁 전", {}, true, "2026-12-25T10:37:59Z", { AA: "오늘 저녁에 조사합니다", BB: "오늘 저녁에 조사합니다", CC: "차례를 기다립니다" }],
    ["저녁 뒤", { remaining_today: 0 }, true, "2026-12-25T10:38:00Z", { AA: "내일 저녁에 조사합니다", BB: "내일 저녁에 조사합니다", CC: "차례를 기다립니다" }],
    ["오늘 한 건 남음", { remaining_today: 1 }, true, "2026-12-25T00:00:00Z", { AA: "오늘 저녁에 조사합니다", BB: "차례를 기다립니다" }],
    ["이번 달 한 건 남음", { used: 9 }, true, "2026-12-25T00:00:00Z", { AA: "오늘 저녁에 조사합니다", BB: "차례를 기다립니다" }],
    ["달 한도 소진", { used: 10 }, true, "2026-12-25T00:00:00Z", { AA: "다음 달에 조사합니다", CC: "다음 달에 조사합니다" }],
    ["출입증 없음", { used: 10 }, false, "2026-12-25T00:00:00Z", { AA: "AI 직원이 아직 출근하지 않았습니다" }],
  ];
  for (const [name, status, has_pass, at, want] of cases) {
    show({ research: researchData(three, status), reviewer: reviewerData({ has_pass }) }, {}, new Date(at));
    const rows = within(within(desk()).getByRole("list", { name: "기다리는 의뢰" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector("b")!.textContent)).toEqual(["AA", "BB", "CC"]);
    for (const [ticker, text] of Object.entries(want))
      expect([name, rows.find((r) => r.querySelector("b")!.textContent === ticker)!.textContent]).toEqual([name, expect.stringContaining(text)]);
    expect(within(desk()).queryAllByRole("link").map((a) => a.getAttribute("href")).includes("#rules")).toBe(!has_pass);
    cleanup();
  }
});

test("취소는 한 번 더 확인하고, 취소한 의뢰는 보이지 않는다", async () => {
  const cancelResearch = vi.fn(async () => {});
  const { user } = show({ research: researchData([waitingRequest(), waitingRequest({ id: "x", ticker: "GONE", canceled_at: "2026-12-24T01:00:00Z" })]) }, { cancelResearch });
  expect(desk().textContent).not.toContain("GONE");
  await user.click(within(desk()).getByRole("button", { name: "COST 의뢰 취소" }));
  expect(cancelResearch).not.toHaveBeenCalled();
  await user.click(within(desk()).getByRole("button", { name: "COST 의뢰 정말 취소" }));
  expect(cancelResearch).toHaveBeenCalledWith(waitingRequest().id);
});

test("자료에 여섯 칸과 출처, 안내 문구가 보이고 목록으로 돌아온다", async () => {
  const { user } = await read(reportedRequest());
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
    ["무엇으로 돈을 버나", "숫자", "최근 6개월에 있었던 일", "회사가 스스로 밝힌 위험", "궁금한 점에 대한 답", "찾지 못한 것"]);
  const text = document.body.textContent!;
  for (const t of ["회원비를 올려도 되나?", "2,750억 달러", "2025 회계연도", "2026-12-10", "지역별 갱신율", "AI가 모은 자료라 틀릴 수 있습니다. 판단은 대표가 합니다."]) expect(text).toContain(t);
  expect(screen.getByRole("heading", { level: 2, name: /^COST .+ · \d{4}년 \d{1,2}월 \d{1,2}일$/ })).toBeTruthy();
  expect(text).not.toContain("김서연 애널리스트 ·");
  expect(text).not.toContain("원문 확인"); // 직접 열지 못한 출처만 표시한다
  expect(screen.getByRole("link", { name: "어느 기사" }).parentElement!.textContent).toContain("검색 결과로만 확인");
  expect(screen.getAllByRole("link", { name: "매출 공시" })).toHaveLength(1); // 같은 이름과 출처는 한 번만
  await user.click(screen.getByRole("button", { name: "목록으로" }));
  expect(desk()).toBeTruthy();
});

test("태그가 든 자료는 글자로만 보이고 https가 아닌 주소는 링크가 되지 않는다", async () => {
  const report = { ...reportedRequest().report!, numbers: [], events: [], risks: [], answer: [],
    business: [{ text: "<img src=x onerror=alert(1)>", sources: [{ title: "나쁜 글", url: "javascript:alert(1)", opened: true }] }] };
  await read(reportedRequest({ report }));
  expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
  expect(screen.queryAllByRole("link")).toEqual([]);
});

test("찾지 못한 것만 있는 자료도 열리고 빈 제목이 없다", async () => {
  await read(reportedRequest({ question: "", report: { business: [], numbers: [], events: [], risks: [], answer: [], missing: ["이 티커의 회사를 찾지 못했습니다."] } }));
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["찾지 못한 것"]);
  expect(document.body.textContent).toContain("이 티커의 회사를 찾지 못했습니다.");
});

test("30일이 지나면 오래된 자료라고 표시한다", () => {
  const at = Date.parse(reportedRequest().reported_at!);
  for (const [ms, old] of [[720 * 3_600_000, false], [720 * 3_600_000 + 1000, true]] as const) {
    show({ research: researchData([reportedRequest()]) }, {}, new Date(at + ms));
    expect(desk().textContent!.includes("오래된 자료")).toBe(old);
    cleanup();
  }
});

test("이 종목으로 결재서를 쓰면 티커와 회사 이름만 차 있다", async () => {
  const { user } = await read(reportedRequest());
  await user.click(screen.getByRole("button", { name: "이 종목으로 결재서 쓰기" }));
  expect([input("티커").value, input("회사 이름").value]).toEqual(["COST", "코스트코"]);
  expect([1, 2, 3].map((i) => input(`사는 이유 ${i}`).value)).toEqual(["", "", ""]);
  expect(input("금액 (달러)").value).toBe("");
  expect(screen.getByText(/김서연의 조사 자료/).closest("details")!.open).toBe(false);
});

test("같은 종목의 작성 중인 매수 결재서가 있으면 그것을 연다", async () => {
  const draft = { ...proposal().draft, ticker: "cost", memo: { ...proposal().draft.memo, reasons: ["쓰던 이유", "", ""] } };
  const server = proposal({ status: "draft", ticker: null, draft });
  for (const where of ["서버", "이 기기"]) {
    if (where === "이 기기") localStorage.setItem("office.draft.55555555-5555-4555-8555-555555555555", JSON.stringify({ draft, base: null }));
    const { user } = await read(reportedRequest(), { proposals: where === "서버" ? [server] : [] });
    await user.click(screen.getByRole("button", { name: "이 종목으로 결재서 쓰기" }));
    expect([where, input("사는 이유 1").value]).toEqual([where, "쓰던 이유"]);
    cleanup();
  }
});

test("매수 결재서에 같은 티커의 가장 최근 자료가 접혀 있다", async () => {
  const newer = reportedRequest({ id: "n", ticker: "AAPL", report: { ...reportedRequest().report!, missing: ["새 자료"] } });
  const older = reportedRequest({ id: "o", ticker: "AAPL", reported_at: "2026-12-01T00:00:00Z", report: { ...reportedRequest().report!, missing: ["옛 자료"] } });
  const research = researchData([waitingRequest({ ticker: "AAPL" }), older, newer]);
  const fold = () => screen.queryByText(/김서연의 조사 자료/)?.closest("details");
  const sell = { side: "sell" as const, ticker: "AAPL", company_name: "애플", quantity: "1", memo: { reason: "이유" } };
  for (const [name, p, seen] of [
    ["제출한 매수", proposal(), true],
    ["작성 중인 매수", proposal({ status: "draft", ticker: null, draft: { ...proposal().draft, ticker: "aapl" } }), true],
    ["제출 전에 버린 매수", proposal({ status: "withdrawn", ticker: null, company_name: null, submitted_at: null, ready_at: null }), true],
    ["티커도 안 쓰고 버린 매수", proposal({ status: "withdrawn", ticker: null, submitted_at: null, ready_at: null, draft: { ...proposal().draft, ticker: "" } }), false],
    ["다른 티커", proposal({ ticker: "MSFT" }), false],
    ["매도", proposal({ side: "sell", quantity: "1", draft: sell }), false],
  ] as const) {
    const { user } = show({ proposals: [p], research });
    await user.click(within(screen.getByRole("list", { name: "결재 목록" })).getByRole("button"));
    expect([name, !!fold()]).toEqual([name, seen]);
    if (seen) {
      expect(fold()!.open).toBe(false);
      expect(fold()!.textContent).toContain("새 자료");
      expect(fold()!.textContent).not.toContain("옛 자료");
    }
    cleanup();
  }
});
