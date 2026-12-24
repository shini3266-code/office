import { afterAll, beforeAll, expect, test } from "vitest";
import { expectCode, rpc, startDb, type Db, type User } from "./harness";
import { closeMonth, company, foundedAt, points, prices, inherit, setGoals, trade, withdraw } from "./helpers";

let db: Db;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db?.stop());

const Q1 = "2027-01-01";
const IN_APR = "2027-04-05T03:00:00Z";
const board = (u: User, p_quarter = Q1, p_now = IN_APR) => rpc(db.admin, "_hold_board", { p_user: u.id, p_quarter, p_now });
const statusAt = (u: User, p_now: string) => rpc(db.admin, "_growth_status", { p_user: u.id, p_now });
const promotions = async (u: User) => (await db.admin.query("select * from promotions where user_id = $1 order by id", [u.id])).rows;
const openRoom = (u: User, p_promotion_id: number, p_room: string) => rpc(u.db, "open_room", { p_promotion_id, p_room });

async function founded(at = "2026-12-31T15:00:00Z"): Promise<User> { // 서울 1월 1일
  const me = await company(db, "10000");
  await foundedAt(db, me, at);
  await setGoals(me);
  return me;
}
/** n월을 결산한다. lose를 주면 재발 방지책을 쓰지 않은 사고 하나를 남긴다. */
async function month(me: User, n: number, lose = false) {
  if (lose) await trade(me, { accident_note: "x" });
  const two = (v: number) => String(v).padStart(2, "0");
  return closeMonth(db, me, `2027-${two(n)}-01`, `2027-${two(n + 1)}-05T03:00:00Z`);
}
/** 점수를 바로 정한 결산 한 줄 */
const fakeMonth = (u: User, m: string, review = 30, accident = 30) => db.admin.query(
  `insert into month_closings (user_id, month, points_close, points_review, points_accident, equity, cash, net_deposits, nav, building, broker, note, last_trade_id, closed_at)
   values ($1, $2, 40, $3, $4, 1, 1, 1, 1000, 0, '{}', 'x', 0, now())`, [u.id, m, review, accident]);

test("분기 마지막 달을 결산해야 이사회가 열린다", async () => {
  const me = await founded();
  await month(me, 1);
  await month(me, 2);
  expect((await statusAt(me, IN_APR)).board_quarter).toBeNull();
  await expectCode(board(me), "board_not_ready");
  await month(me, 3);
  expect((await statusAt(me, IN_APR)).board_quarter).toBe(Q1);
  expect(await board(me)).toMatchObject({ quarter: Q1, points: 300, passed: true });
  expect((await statusAt(me, IN_APR)).board_quarter).toBeNull();
});

test("다음 분기 말까지만 열 수 있다", async () => {
  const [ok, late] = [await founded(), await founded()];
  for (const u of [ok, late]) for (const m of ["2027-01-01", "2027-02-01", "2027-03-01"]) await fakeMonth(u, m);
  await expectCode(board(late, Q1, "2027-06-30T15:00:00Z"), "board_not_ready");
  await expectCode(board(ok, "2027-02-01", IN_APR), "board_not_ready");
  expect((await board(ok, Q1, "2027-06-30T14:59:59Z")).passed).toBe(true);
});

test("240점이면 승진하고 모자라면 승진하지 않는다", async () => {
  const [enough, short] = [await founded(), await founded()];
  for (const u of [enough, short]) {
    await month(u, 1, true);
    await month(u, 2, true);
    expect(points(await month(u, 3, u === short))).toEqual([40, 30, u === short ? 0 : 30]);
  }
  expect(await board(enough)).toMatchObject({ points: 240, passed: true });
  expect(await board(short)).toMatchObject({ points: 210, passed: false });
  expect((await promotions(enough)).map((p) => p.source)).toEqual(["first_closing", "board"]);
  expect((await promotions(short)).map((p) => p.source)).toEqual(["first_closing"]);
});

test("놓친 달은 0점으로 센다", async () => {
  const me = await founded();
  await month(me, 2);
  await month(me, 3);
  expect(await board(me)).toMatchObject({ points: 200, passed: false });
});

test("같은 분기 이사회를 동시에 두 번 열어도 승진은 하나다", async () => {
  const me = await founded();
  const seoul = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const q = new Date(Date.UTC(Number(seoul.slice(0, 4)), Math.floor((Number(seoul.slice(5, 7)) - 1) / 3) * 3 - 3, 1));
  const at = (i: number) => new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + i, 1)).toISOString().slice(0, 10);
  for (const i of [0, 1, 2]) await fakeMonth(me, at(i));
  const second = await db.as(me.id);
  const [a, b] = await Promise.all([me.db, second].map((c) => rpc(c, "hold_board", { p_quarter: at(0) })));
  expect(a.id).toBe(b.id);
  expect(await promotions(me)).toHaveLength(1);
});

test("승진은 모두 다섯 번까지다", async () => {
  const me = await founded();
  for (let i = 0; i < 5; i += 1)
    await db.admin.query("insert into promotions (user_id, source, source_key) values ($1, 'board', $2)", [me.id, `2020-0${i}`]);
  for (const m of ["2027-01-01", "2027-02-01", "2027-03-01"]) await fakeMonth(me, m);
  expect((await board(me)).passed).toBe(true);
  expect(await promotions(me)).toHaveLength(5);
});

test("승진 하나로 방 하나만 연다", async () => {
  const [me, other] = [await founded(), await founded()];
  await month(me, 1);
  await month(other, 1);
  const [{ id }] = await promotions(me);
  expect((await statusAt(me, IN_APR)).open_promotion_id).toBe(Number(id));
  await expectCode(openRoom(other, id, "reels"), "invalid_input");
  await expectCode(openRoom(me, id, "finance"), "invalid_input");
  await openRoom(me, id, "reels");
  await expectCode(openRoom(me, id, "brand"), "wrong_status");
  const next = (await db.admin.query("insert into promotions (user_id, source, source_key) values ($1, 'board', 'x') returning id", [me.id])).rows[0].id;
  await expectCode(openRoom(me, next, "reels"), "invalid_input");
  expect(await statusAt(me, IN_APR)).toMatchObject({ rooms: ["reels"], rank: 2, open_promotion_id: Number(next) });
});

test("방이 닫혀 있으면 편지와 정원을 저장할 수 없고, 편지는 분기에 한 통이다", async () => {
  const me = await founded();
  await month(me, 1);
  const letter = (p_body: string) => rpc(me.db, "write_letter", { p_body });
  const garden = (p_garden: object) => rpc(me.db, "save_garden", { p_garden });
  await expectCode(letter("안녕"), "room_locked");
  await expectCode(garden({ cat: "cheese", decor: [] }), "room_locked");
  await db.admin.query("insert into promotions (user_id, source, source_key, room_id) values ($1, 'board', 'a', 'carousel'), ($1, 'board', 'b', 'partner')", [me.id]);
  await expectCode(letter("  "), "invalid_input");
  await letter("안녕");
  await expectCode(letter("또"), "wrong_status");
  const { rows } = await db.admin.query("select body, opens_at = written_at + interval '1 year' as ok from letters where user_id = $1", [me.id]);
  expect(rows).toEqual([{ body: "안녕", ok: true }]);
  for (const bad of [{ cat: "dog", decor: [] }, { cat: "cheese", decor: ["tv"] }, { cat: "cheese" }, { cat: "cheese", decor: ["tree", "tree"] }])
    await expectCode(garden(bad), "invalid_input");
  await garden({ cat: "cheese", decor: ["tree", "pond"], extra: 1 });
  expect((await statusAt(me, IN_APR)).garden).toEqual({ cat: "cheese", decor: ["tree", "pond"] });
});

test("분기 최대 하락을 기록한다", async () => {
  const me = await founded();
  await inherit(me, [{ ticker: "HHH", quantity: "100", avg_cost: "100", price: "100" }]);
  await prices(me, { HHH: "80" }); // 1000 -> 900
  await prices(me, { HHH: "90" }); // 950
  await db.admin.query("update nav_points set created_at = '2027-02-10' where user_id = $1", [me.id]);
  for (const m of ["2027-01-01", "2027-02-01", "2027-03-01"]) await fakeMonth(me, m);
  expect(Number((await board(me)).max_drawdown_pct)).toBe(10);
});

test("분기 전의 최고점에서 내려온 것도 하락으로 센다", async () => {
  const me = await founded();
  await inherit(me, [{ ticker: "HHH", quantity: "100", avg_cost: "100", price: "100" }]);
  await db.admin.query("update nav_points set created_at = '2026-12-20' where user_id = $1", [me.id]);
  await prices(me, { HHH: "80" });
  await db.admin.query("update nav_points set created_at = '2027-01-10' where user_id = $1 and cause = 'prices'", [me.id]);
  for (const m of ["2027-01-01", "2027-02-01", "2027-03-01"]) await fakeMonth(me, m);
  expect(Number((await board(me)).max_drawdown_pct)).toBe(10);
});

test("성장 현황", async () => {
  const me = await company(db, "10000");
  const s = await rpc(me.db, "growth_status");
  expect(s).toMatchObject({
    goals: null, suggested_goals: { office: "20000.00", floor: "50000.00", hq: "100000.00" }, building: 0, rank: 0, equity: "10000.00",
    net_deposits: "10000.00", closable_month: null, to_review: [], to_follow_up: [], board_quarter: null, open_promotion_id: null,
    rooms: [], can_change_goals: true,
  });
  await foundedAt(db, me, "2026-12-31T15:00:00Z");
  await setGoals(me);
  const t = await trade(me, { accident_note: "x" });
  expect(await statusAt(me, "2027-02-05T03:00:00Z")).toMatchObject({
    goals: { office: "20000", floor: "50000", hq: "100000" }, suggested_goals: null, closable_month: "2027-01-01", to_follow_up: [Number(t.id)], can_change_goals: false });
  const empty = await company(db, "10000");
  await withdraw(empty, "10000");
  expect((await rpc(empty.db, "growth_status")).suggested_goals).toBeNull();
  await expectCode(rpc((await db.user()).db, "growth_status"), "no_company");
});
