import type pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { ago, approve, approved, buyDraft, company, fullMemo, sellDraft, submit, trade } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const issue = (u: User): Promise<string> => rpc(u.db, "issue_reviewer_pass");
const reviewer = async (u: User) => db.guest({ "x-reviewer-token": await issue(u) });
const inbox = (c: pg.Client) => rpc(c, "reviewer_inbox");
const point = (over: object = {}) => ({ field: "reasons", claim: "이유 2와 3이 같은 말이다", detail: "둘 다 시장이 커진다는 말이다.", sources: [], ...over });
const three = (first: object = {}) => [
  point(first), point({ field: "bear_cases", sources: [{ title: "10-K 공시", url: "https://www.sec.gov/a?b=1", opened: true }] }), point({ field: "exit_conditions" }),
];
const file = (c: pg.Client, p: { id: string; submitted_at: string }, p_points: unknown = three()) =>
  rpc(c, "reviewer_file", { p_proposal: p.id, p_submitted_at: p.submitted_at, p_points });
const reviews = async (u: User) => (await u.db.query("select * from ai_reviews order by id")).rows;
const revise = (u: User, p_id: string) => rpc(u.db, "revise_proposal", { p_id });

test("출입증이 없거나 틀리거나 없앤 뒤에는 읽기와 쓰기가 모두 막힌다", async () => {
  const me = await company(db, "10000");
  await submit(me, buyDraft());
  const good = await reviewer(me);
  const { proposals: [p] } = await inbox(good);
  await rpc(me.db, "revoke_reviewer_pass");
  for (const c of [good, await db.guest(), await db.guest({ "x-reviewer-token": "" }), await db.guest({ "x-reviewer-token": "a".repeat(64) })]) {
    await expectCode(inbox(c), "invalid_pass");
    await expectCode(file(c, p), "invalid_pass");
  }
  const bare = await db.guest();
  await bare.query("select set_config('request.headers', '', false)");
  await expectCode(inbox(bare), "invalid_pass");
  expect(await reviews(me)).toEqual([]);
});

test("다시 만들면 옛 출입증은 막히고 새 것만 통한다", async () => {
  const me = await company(db, "10000");
  const old = await reviewer(me);
  await inbox(old);
  const next = await reviewer(me);
  await expectCode(inbox(old), "invalid_pass");
  expect((await inbox(next)).proposals).toEqual([]);
});

test("출입증 원문은 어느 표에도 없고, 로그인한 사람도 해시를 읽을 수 없다", async () => {
  const me = await company(db);
  const token = await issue(me);
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  const { rows } = await db.admin.query("select t::text as row from reviewer_passes t where user_id = $1", [me.id]);
  expect(rows).toHaveLength(1);
  expect(rows[0].row).not.toContain(token);
  await expect(me.db.query("select token_hash from reviewer_passes")).rejects.toThrow(/permission denied/);
});

test("현황은 출입증, 마지막 방문, 이번 달 건수를 알려 준다", async () => {
  const me = await company(db, "10000");
  expect(await rpc(me.db, "reviewer_status")).toEqual({ has_pass: false, issued_at: null, last_seen_at: null, used: 0, month_limit: 10 });
  const c = await reviewer(me);
  expect(await rpc(me.db, "reviewer_status")).toMatchObject({ has_pass: true, issued_at: expect.any(String), last_seen_at: null });
  await submit(me, buyDraft());
  await file(c, (await inbox(c)).proposals[0]);
  expect(await rpc(me.db, "reviewer_status")).toMatchObject({ has_pass: true, last_seen_at: expect.any(String), used: 1 });
});

test("승인을 기다리는 매수 결재서만 정해진 칸으로 나온다", async () => {
  const me = await company(db, "10000");
  const other = await company(db, "10000");
  await submit(other, buyDraft({ ticker: "THEIRS" }));
  await trade(me, { accident_note: "x" });
  await submit(me, sellDraft({ quantity: "1" }));
  await approved(db, me, buyDraft({ ticker: "DONE", amount_usd: "100" }));
  const gone = await submit(me, buyDraft({ ticker: "GONE" }));
  await rpc(me.db, "close_proposal", { p_id: gone, p_action: "withdraw", p_note: "" });
  const back = await submit(me, buyDraft({ ticker: "BACK" }));
  await revise(me, back);
  const id = await submit(me, buyDraft({ ticker: "BBB" }));
  const got = await inbox(await reviewer(me));
  expect(got.proposals).toHaveLength(1);
  const [p] = got.proposals;
  expect(Object.keys(p).sort()).toEqual(["company_name", "id", "max_price_usd", "memo", "submitted_at", "ticker", "weight_pct"]);
  expect(p).toMatchObject({ id, ticker: "BBB", company_name: "에이 회사", max_price_usd: "100", weight_pct: "10.00", memo: fullMemo });
  expect(JSON.stringify(got)).not.toMatch(/amount_usd|equity|cash/);
  expect(got).toMatchObject({ remaining_month: 10, remaining_today: 3 });
});

test("오래 기다린 결재서부터 하루에 쓸 수 있는 만큼만 준다", async () => {
  const me = await company(db, "10000");
  for (const [i, ticker] of ["AA", "BB", "CC", "DD"].entries()) await ago(db, await submit(me, buyDraft({ ticker, amount_usd: "100" })), `${i + 1} hours`);
  expect((await inbox(await reviewer(me))).proposals.map((p: any) => p.ticker)).toEqual(["DD", "CC", "BB"]);
});

test("반론을 남기면 목록에서 빠지고 그때의 글이 함께 남으며, 두 번 보내도 한 줄이다", async () => {
  const me = await company(db, "10000");
  await submit(me, buyDraft());
  const c = await reviewer(me);
  const [p] = (await inbox(c)).proposals;
  const id = await file(c, p);
  expect(await file(c, p, three({ claim: "다른 글" }))).toBe(id);
  expect((await inbox(c)).proposals).toEqual([]);
  const rows = await reviews(me);
  expect(rows).toHaveLength(1);
  expect(rows[0].points).toEqual(three());
  expect(rows[0].snapshot).toEqual({ ticker: "AAA", company_name: "에이 회사", max_price_usd: "100", memo: fullMemo });
});

test("읽는 사이 다시 제출하거나 철회하거나 승인하면 저장하지 않는다", async () => {
  const me = await company(db, "10000");
  const c = await reviewer(me);
  const resubmitted = await submit(me, buyDraft());
  const [old] = (await inbox(c)).proposals;
  await revise(me, resubmitted);
  await expectCode(file(c, old), "wrong_status");
  await rpc(me.db, "submit_proposal", { p_id: resubmitted });
  await expectCode(file(c, old), "wrong_status");
  const [now] = (await inbox(c)).proposals;
  await rpc(me.db, "close_proposal", { p_id: resubmitted, p_action: "withdraw", p_note: "" });
  await expectCode(file(c, now), "wrong_status");
  const done = await submit(me, buyDraft());
  await ago(db, done, "24 hours");
  const [ready] = (await inbox(c)).proposals;
  await approve(me, done);
  await expectCode(file(c, ready), "wrong_status");
  expect(await reviews(me)).toEqual([]);
});

test("다시 제출하면 다시 목록에 나오고 예전 반론은 남는다", async () => {
  const me = await company(db, "10000");
  const c = await reviewer(me);
  const id = await submit(me, buyDraft());
  await file(c, (await inbox(c)).proposals[0]);
  await revise(me, id);
  await submit(me, buyDraft({ memo: { ...fullMemo, why_now: "고친 이유" } }), id);
  const [p] = (await inbox(c)).proposals;
  expect(p.memo.why_now).toBe("고친 이유");
  await file(c, p);
  expect((await reviews(me)).map((r) => r.snapshot.memo.why_now)).toEqual([fullMemo.why_now, "고친 이유"]);
});

test("남의 결재서와 매도 결재서에는 쓸 수 없다", async () => {
  const me = await company(db, "10000");
  const other = await company(db, "10000");
  const id = await submit(other, buyDraft());
  const [theirs] = (await inbox(await reviewer(other))).proposals;
  const c = await reviewer(me);
  await expectCode(file(c, theirs), "invalid_input");
  await trade(me, { accident_note: "x" });
  const sell = await submit(me, sellDraft({ quantity: "1" }));
  const { rows } = await db.admin.query("select submitted_at::text as at from proposals where id = $1", [sell]);
  await expectCode(file(c, { id: sell, submitted_at: rows[0].at }), "wrong_status");
  expect(id).toBe(theirs.id);
});

test("하루 4번째는 거절한다", async () => {
  const me = await company(db, "10000");
  const c = await reviewer(me);
  for (const ticker of ["AA", "BB", "CC", "DD"]) await submit(me, buyDraft({ ticker, amount_usd: "100" }));
  const { proposals } = await inbox(c);
  const { rows: [last] } = await db.admin.query("select id, to_jsonb(submitted_at) as submitted_at from proposals where user_id = $1 and ticker = 'DD'", [me.id]);
  for (const p of proposals) await file(c, p);
  expect(await inbox(c)).toEqual({ proposals: [], remaining_month: 7, remaining_today: 0 });
  await expectCode(file(c, last), "review_limit");
});

test("한 달 10건을 쓰면 한국 시각 다음 달 1일에 다시 열린다", async () => {
  const me = await company(db, "10000");
  const id = await submit(me, buyDraft());
  const add = (at: string) => db.admin.query(
    "insert into ai_reviews (user_id, proposal_id, submitted_at, snapshot, points, created_at) values ($1, $2, $3, '{}', '[]', $3)", [me.id, id, at]);
  const quota = (p_now: string) => rpc(db.admin, "_reviewer_quota", { p_user: me.id, p_now });
  for (let d = 1; d <= 9; d++) await add(`2027-01-1${d}T03:00:00Z`);
  expect(await quota("2027-01-31T14:59:59Z")).toEqual({ month: 1, today: 3 });
  await add("2026-12-31T15:00:00Z"); // 서울은 1월 1일
  expect(await quota("2027-01-31T14:59:59Z")).toEqual({ month: 0, today: 3 });
  expect(await quota("2027-01-31T15:00:00Z")).toEqual({ month: 10, today: 3 });
  expect(await quota("2027-01-11T14:59:59Z")).toMatchObject({ today: 2 });
});

test("이번 달 11번째는 저장되지 않는다", async () => {
  const me = await company(db, "10000");
  const id = await submit(me, buyDraft());
  const c = await reviewer(me);
  const [p] = (await inbox(c)).proposals;
  // 이번 달 1일(서울)에 쓴 것으로 넣는다. 1일이 아니면 하루 한도는 남아 있다.
  await db.admin.query(`insert into ai_reviews (user_id, proposal_id, submitted_at, snapshot, points, created_at)
    select $1, $2, now() - make_interval(days => g), '{}', '[]', date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
    from generate_series(1, 10) g`, [me.id, id]);
  await expectCode(file(c, p), "review_limit");
  expect((await inbox(c)).proposals).toEqual([]);
});

test("형식이 다른 반론은 거절한다", async () => {
  const me = await company(db, "10000");
  await submit(me, buyDraft());
  const c = await reviewer(me);
  const [p] = (await inbox(c)).proposals;
  const src = (over: object) => ({ sources: [{ title: "글", url: "https://a.com/", opened: true, ...over }] });
  const { sources: _, ...missing } = point();
  const bad: [string, unknown][] = [
    ["2개", three().slice(1)], ["4개", [...three(), point()]], ["배열 아님", {}], ["빈 값", null], ["글자", [1, 2, 3]],
    ["빈 문장", three({ claim: " \n" })], ["긴 요점", three({ claim: "가".repeat(121) })], ["긴 설명", three({ detail: "가".repeat(601) })],
    ["숫자 요점", three({ claim: 3 })], ["모르는 칸 이름", three({ field: "verdict" })], ["빈 배열 칸", three({ field: [] })], ["칸 여러 개", three({ field: ["reasons", "why_now"] })], ["남는 칸", three({ rating: "buy" })],
    ["빠진 칸", [missing, point(), point()]], ["출처가 배열 아님", three({ sources: "https://a.com" })],
    ["출처 6개", three({ sources: Array(6).fill(src({}).sources[0]) })], ["http", three(src({ url: "http://a.com" }))],
    ["코드 주소", three(src({ url: "javascript:alert(1)" }))], ["줄 바꾼 주소", three(src({ url: "https://a.com/\nx" }))],
    ["태그 든 주소", three(src({ url: 'https://a.com/"><b>' }))], ["긴 주소", three(src({ url: `https://a.com/${"a".repeat(1000)}` }))],
    ["글자 opened", three(src({ opened: "true" }))], ["빈 제목", three(src({ title: "" }))], ["출처의 남는 칸", three(src({ note: "x" }))],
  ];
  for (const [name, points] of bad) {
    const code = await file(c, p, points).then(() => "저장됨", (e: Error) => e.message);
    expect([name, code]).toEqual([name, "invalid_input"]);
  }
  await file(c, p, three({ claim: "가".repeat(120), detail: "<b>글자</b>" }));
});

test("반론이 없어도 승인할 수 있고, 승인한 뒤에도 반론이 남는다", async () => {
  const me = await company(db, "10000");
  await approved(db, me, buyDraft({ amount_usd: "100" }));
  const id = await submit(me, buyDraft({ ticker: "BBB", amount_usd: "100" }));
  await ago(db, id, "24 hours");
  const c = await reviewer(me);
  await file(c, (await inbox(c)).proposals[0]);
  await approve(me, id);
  expect((await reviews(me)).map((r) => r.proposal_id)).toEqual([id]);
});
