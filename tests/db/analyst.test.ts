import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { buyDraft, company, submit } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const analyst = async (u: User) => db.guest({ "x-reviewer-token": await rpc(u.db, "issue_reviewer_pass") });
const inbox = (c: pg.Client) => rpc(c, "analyst_inbox");
const status = (u: User) => rpc(u.db, "analyst_status");
const ask = async (u: User, over: object = {}) => {
  const args = { p_id: randomUUID(), p_ticker: "COST", p_company_name: "코스트코", p_question: "회원비를 올려도 되나?", ...over };
  await rpc(u.db, "request_research", args);
  return args.p_id;
};
const source = (over: object = {}) => ({ title: "10-K 공시", url: "https://data.sec.gov/a?b=1", opened: true, ...over });
const fact = (over: object = {}) => ({ text: "창고형 매장의 회원비로 돈을 번다.", sources: [source()], ...over });
const report = (over: object = {}) => ({
  business: [fact()], numbers: [{ label: "매출", period: "2026 회계연도", value: "2,750억 달러", sources: [source()] }],
  events: [{ date: "2026-12-10", ...fact() }], risks: [fact()], answer: [fact()], missing: ["회원 유지율의 지역별 숫자"], ...over,
});
const none = { business: [], numbers: [], events: [], risks: [], answer: [], missing: ["이 티커의 회사를 찾지 못했습니다."] };
const file = (c: pg.Client, p_request: string, p_report: unknown = report()) => rpc(c, "analyst_file", { p_request, p_report });
const rows = async (u: User) => (await u.db.query("select * from research_requests order by created_at, id")).rows;
/** 의뢰한 시각이나 자료가 온 시각을 옮긴다. */
const move = (id: string, column: "created_at" | "reported_at", at: string) =>
  db.admin.query(`update research_requests set ${column} = $2 where id = $1`, [id, at]);

test("출입증이 없거나 틀리거나 없앤 뒤에는 두 창구가 모두 막힌다", async () => {
  const me = await company(db);
  const id = await ask(me);
  const good = await analyst(me);
  await inbox(good);
  await rpc(me.db, "revoke_reviewer_pass");
  for (const c of [good, await db.guest(), await db.guest({ "x-reviewer-token": "a".repeat(64) })]) {
    await expectCode(inbox(c), "invalid_pass");
    await expectCode(file(c, id), "invalid_pass");
  }
  expect((await rows(me))[0].report).toBeNull();
});

test("의뢰는 정해진 칸만 나가고, 자료를 남기면 목록에서 빠진다", async () => {
  const me = await company(db, "10000");
  await submit(me, buyDraft());
  const id = await ask(me, { p_ticker: " cost " });
  const c = await analyst(me);
  const got = await inbox(c);
  expect(got).toEqual({
    requests: [{ id, ticker: "COST", company_name: "코스트코", question: "회원비를 올려도 되나?", created_at: expect.any(String) }],
    remaining_month: 10, remaining_today: 2,
  });
  const at = await file(c, id);
  expect(at).toEqual(expect.any(String));
  expect(await inbox(c)).toEqual({ requests: [], remaining_month: 9, remaining_today: 1 });
  const [row] = await rows(me);
  expect(row.report).toEqual(report());
  expect(row.reported_at.getTime()).toBe(Date.parse(at));
});

test("같은 의뢰를 두 번 보내면 한 건이고, 남의 번호는 쓸 수 없다", async () => {
  const me = await company(db);
  const other = await company(db);
  const id = await ask(me);
  await ask(me, { p_id: id });
  expect(await rows(me)).toHaveLength(1);
  await expectCode(ask(other, { p_id: id }), "invalid_input");
  await expectCode(ask(me, { p_id: null }), "invalid_input");
  expect(await rows(other)).toEqual([]);
});

test("같은 종목은 기다리는 동안 한 번만 맡기고, 자료가 오거나 취소하면 다시 맡긴다", async () => {
  const me = await company(db);
  const first = await ask(me);
  await expectCode(ask(me, { p_ticker: "cost" }), "already_requested");
  await rpc(me.db, "cancel_research", { p_id: first });
  const second = await ask(me);
  await file(await analyst(me), second);
  await ask(me);
  expect(await rows(me)).toHaveLength(3);
});

test("기다리는 의뢰는 10개까지다", async () => {
  const me = await company(db);
  const ids = [];
  for (let i = 0; i < 10; i++) ids.push(await ask(me, { p_ticker: `T${i}` }));
  await expectCode(ask(me, { p_ticker: "MORE" }), "too_many_requests");
  await rpc(me.db, "cancel_research", { p_id: ids[0] });
  await ask(me, { p_ticker: "MORE" });
});

test("잘못 적은 의뢰는 받지 않는다", async () => {
  const me = await company(db);
  for (const over of [{ p_ticker: "" }, { p_ticker: "삼성" }, { p_company_name: " " }, { p_company_name: "가".repeat(201) }, { p_question: "가".repeat(201) }])
    await expectCode(ask(me, over), "invalid_input");
  await ask(me, { p_company_name: "가".repeat(200), p_question: "가".repeat(200) });
  await ask(me, { p_ticker: "BRK.B", p_question: null });
  expect((await rows(me)).map((r) => r.question.length)).toEqual([200, 0]);
});

test("조사하는 사이 취소하면 저장되지 않고 한도도 줄지 않는다", async () => {
  const me = await company(db);
  const id = await ask(me);
  const c = await analyst(me);
  await inbox(c);
  await rpc(me.db, "cancel_research", { p_id: id });
  await rpc(me.db, "cancel_research", { p_id: id });
  expect((await inbox(c)).requests).toEqual([]);
  await expectCode(ask(me, { p_id: id }), "wrong_status"); // 맡긴 것처럼 보이면 안 된다
  await expectCode(file(c, id), "wrong_status");
  expect(await status(me)).toMatchObject({ used: 0, remaining_today: 2 });
  const done = await ask(me);
  await file(c, done);
  await expectCode(rpc(me.db, "cancel_research", { p_id: done }), "wrong_status");
});

test("같은 자료를 두 번 보내도 처음 것이 남는다", async () => {
  const me = await company(db);
  const id = await ask(me);
  const c = await analyst(me);
  const at = await file(c, id);
  expect(await file(c, id, none)).toBe(at);
  expect((await rows(me))[0].report).toEqual(report());
  expect(await status(me)).toMatchObject({ used: 1 });
});

test("남의 의뢰는 읽거나 취소하거나 쓸 수 없다", async () => {
  const me = await company(db);
  const other = await company(db);
  const id = await ask(other);
  const c = await analyst(me);
  expect((await inbox(c)).requests).toEqual([]);
  await expectCode(file(c, id), "invalid_input");
  await expectCode(rpc(me.db, "cancel_research", { p_id: id }), "invalid_input");
  expect(await rows(me)).toEqual([]);
});

test("먼저 맡긴 것부터 하루 2건이고, 3번째 자료는 거절한다", async () => {
  const me = await company(db);
  const ids: Record<string, string> = {};
  for (const [i, t] of ["AA", "BB", "CC"].entries()) await move(ids[t] = await ask(me, { p_ticker: t }), "created_at", `2026-12-0${3 - i}T00:00:00Z`);
  const c = await analyst(me);
  const { requests } = await inbox(c);
  expect(requests.map((r: any) => r.ticker)).toEqual(["CC", "BB"]);
  for (const r of requests) await file(c, r.id);
  expect(await inbox(c)).toEqual({ requests: [], remaining_month: 8, remaining_today: 0 });
  await expectCode(file(c, ids.AA), "research_limit");
});

test("한 달 10건을 쓰면 한국 시각 다음 달 1일에 다시 열린다", async () => {
  const me = await company(db);
  const add = (at: string) => db.admin.query(`insert into research_requests (id, user_id, ticker, company_name, created_at, report, reported_at)
    values (gen_random_uuid(), $1, 'AAA', 'x', $2, '{}', $2)`, [me.id, at]);
  const quota = (p_now: string) => rpc(db.admin, "_analyst_quota", { p_user: me.id, p_now });
  for (let d = 1; d <= 9; d++) await add(`2027-01-1${d}T03:00:00Z`);
  await add("2026-12-31T15:00:00Z"); // 서울은 1월 1일
  expect(await quota("2027-01-31T14:59:59Z")).toEqual({ month: 0, today: 2 });
  expect(await quota("2027-01-31T15:00:00Z")).toEqual({ month: 10, today: 2 });
  expect(await quota("2027-01-11T14:59:59Z")).toMatchObject({ today: 1 });
});

test("이번 달 11번째 자료는 저장되지 않는다", async () => {
  const me = await company(db);
  const id = await ask(me);
  await db.admin.query(`insert into research_requests (id, user_id, ticker, company_name, report, reported_at)
    select gen_random_uuid(), $1, 'AAA', 'x', '{}', date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
    from generate_series(1, 10)`, [me.id]);
  const c = await analyst(me);
  await expectCode(file(c, id), "research_limit");
  expect((await inbox(c)).requests).toEqual([]);
});

test("심사역과 한도도 마지막 방문도 섞이지 않는다", async () => {
  const me = await company(db, "10000");
  expect(await status(me)).toEqual({ last_seen_at: null, used: 0, month_limit: 10, remaining_today: 2 });
  await submit(me, buyDraft());
  const c = await analyst(me);
  const { proposals: [p] } = await rpc(c, "reviewer_inbox");
  expect((await status(me)).last_seen_at).toBeNull();
  const point = { field: "reasons", claim: "같은 말이다", detail: "둘 다 같다.", sources: [] };
  await rpc(c, "reviewer_file", { p_proposal: p.id, p_submitted_at: p.submitted_at, p_points: [point, point, point] });
  expect(await status(me)).toMatchObject({ used: 0, remaining_today: 2 });
  for (const p_ticker of ["AA", "BB"]) await file(c, await ask(me, { p_ticker }));
  expect(await rpc(c, "reviewer_inbox")).toMatchObject({ remaining_month: 9, remaining_today: 2 });

  const fresh = await analyst(me);
  await inbox(fresh);
  expect((await status(me)).last_seen_at).toEqual(expect.any(String));
  expect((await rpc(me.db, "reviewer_status")).last_seen_at).toBeNull();
  await analyst(me);
  expect((await status(me)).last_seen_at).toBeNull();
});

test("찾은 것이 없으면 찾지 못한 것만 적어 저장한다", async () => {
  const me = await company(db);
  const c = await analyst(me);
  const id = await ask(me, { p_question: "" });
  const code = (r: unknown) => file(c, id, r).then(() => "저장됨", (e: Error) => e.message);
  expect(await code({ ...none, missing: [] })).toBe("invalid_input");
  expect(await code(report({ answer: [], risks: [], missing: [] }))).toBe("invalid_input");
  expect(await code(report())).toBe("invalid_input"); // 묻지 않은 답
  await file(c, id, none);
  expect((await rows(me))[0].report).toEqual(none);
});

test("다 찾았으면 찾지 못한 것이 비어도 된다. 물은 답이 비었으면 적어야 한다", async () => {
  const me = await company(db);
  const c = await analyst(me);
  await expectCode(file(c, await ask(me), report({ answer: [], missing: [] })), "invalid_input");
  await file(c, await ask(me, { p_ticker: "AA" }), report({ missing: [] }));
  await file(c, await ask(me, { p_ticker: "BB", p_question: "" }), report({ answer: [], missing: [] }));
});

test("형식이 다른 자료는 거절한다", async () => {
  const me = await company(db);
  const id = await ask(me);
  const c = await analyst(me);
  const { risks: _, ...lacking } = report();
  const src = (...sources: unknown[]) => report({ business: [fact({ sources })] });
  const event = (date: unknown) => report({ events: [{ date, ...fact() }] });
  const number = (over: object) => report({ numbers: [{ ...report().numbers[0], ...over }] });
  const bad: [string, unknown][] = [
    ["빈 값", null], ["배열", []], ["빠진 칸", lacking], ["남는 칸", report({ rating: [] })], ["칸이 글자", report({ business: "글" })],
    ["칸이 null", report({ risks: null })], ["줄이 글자", report({ business: ["글"] })], ["줄의 남는 칸", report({ business: [fact({ view: "좋다" })] })],
    ["사업 4개", report({ business: Array(4).fill(fact()) })], ["숫자 21개", report({ numbers: Array(21).fill(report().numbers[0]) })],
    ["일 7개", report({ events: Array(7).fill(report().events[0]) })], ["위험 6개", report({ risks: Array(6).fill(fact()) })],
    ["답 5개", report({ answer: Array(5).fill(fact()) })], ["못 찾은 것 7개", report({ missing: Array(7).fill("x") })],
    ["빈 글", report({ business: [fact({ text: " \n" })] })], ["긴 글", report({ business: [fact({ text: "가".repeat(601) })] })],
    ["숫자로 된 값", number({ value: 3 })], ["긴 이름", number({ label: "가".repeat(61) })], ["기간 없음", number({ period: "" })],
    ["못 찾은 것이 숫자", report({ missing: [3] })], ["못 찾은 것이 빈 글", report({ missing: [" "] })], ["못 찾은 것이 긺", report({ missing: ["가".repeat(301)] })],
    ["출처 없음", src()], ["출처 6개", src(...Array(6).fill(source()))], ["http", src(source({ url: "http://a.com" }))], ["코드 주소", src(source({ url: "javascript:alert(1)" }))],
    ["줄 바꾼 주소", src(source({ url: "https://a.com/\nx" }))], ["긴 주소", src(source({ url: `https://a.com/${"a".repeat(1000)}` }))],
    ["글자 opened", src(source({ opened: "true" }))], ["출처의 남는 칸", src(source({ note: "x" }))], ["출처가 글자", src("https://a.com")],
    ["없는 달", event("2026-13-40")], ["없는 날", event("2026-02-30")], ["다른 날짜 꼴", event("12/10/2026")], ["날짜가 숫자", event(20261210)], ["날짜 뒤의 줄", event("2026-12-10\n")],
  ];
  for (const [name, r] of bad) {
    const code = await file(c, id, r).then(() => "저장됨", (e: Error) => e.message);
    expect([name, code]).toEqual([name, "invalid_input"]);
  }
  expect((await rows(me))[0].report).toBeNull();
  await file(c, id, report({ business: [fact({ text: "<b>글자</b>", sources: Array(5).fill(source({ opened: false })) })] }));
});
