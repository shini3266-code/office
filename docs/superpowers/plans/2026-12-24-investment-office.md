# 1인 투자회사 오피스 1차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 결재서 없이는 사지 않는 습관을 돕는, 미국 주식 전용 1인 투자회사 웹을 만든다.

**Architecture:** 모든 규칙(24시간, 비중, 현금, 손실 한도)은 Postgres 함수가 판정하고, 브라우저는 표를 읽기만 하며 쓰기는 함수로만 한다. 화면은 기존 Vite + React 앱에 탭을 더하고, 픽셀 오피스는 실제 데이터에서 만든 사건만 표현한다.

**Tech Stack:** Vite 8, React 19, TypeScript 5.9, Supabase(Postgres 17, Auth), `@supabase/supabase-js`, Vitest, `pg`, 기본 설치된 Playwright

**Spec:** `docs/superpowers/specs/2026-12-24-investment-office-design.md`

## Global Constraints

- Supabase 프로젝트는 `office`, ref `rtrmdapleophqikpkleu`만 쓴다. 다른 프로젝트는 건드리지 않는다.
- 미국 상장 주식과 ETF, 달러만 다룬다. 판정은 모두 달러로 하고 원화는 참고용으로만 표시한다.
- 돈, 수량, 환율은 DB에서 `numeric`이다. JS 부동소수로 규칙을 판정하지 않는다.
- 기본 사규: 비중 10%, 숙성 24시간, 최고점 대비 15% 감소, 승인 유효 7일, 현재가 유효 7일.
- 시각 표시와 분기 판정은 `Asia/Seoul`, 체결일은 `America/New_York` 날짜다.
- 화면 문구는 한국어다. 직원 말은 데이터와 규칙에서만 나오며 AI를 쓰지 않는다.
- 매매 횟수나 수익률을 보상하는 표시(배지, 축하, 점수)를 넣지 않는다.
- 관리자 키, 비밀번호, 증권 계좌번호를 코드, 로그, 입력 칸에 두지 않는다.
- 원본 크레딧(갓생맘 @godseng.mom)은 유지한다.
- 배포와 PR 생성은 대표가 요청하거나 승인한 뒤에만 한다.

## Review Focus

설계 문서에 없지만 실제로 쓰다가 부딪힐 상황이다. 괄호는 테스트를 맡은 작업이다.

1. **주식 분할:** 10대 1 분할 뒤에도 평가액과 기준가가 그대로여야 한다. (Task 4)
2. **현재가 오타:** 12.5를 1250으로 잘못 넣어 생긴 가짜 최고점 때문에 매수가 영구히 막히면 안 된다. (Task 2)
3. **같은 요청 재전송:** 느린 휴대폰에서 두 번 눌러도 매매는 한 건이어야 한다. (Task 4)
4. **현금보다 큰 매매 입력:** 빠뜨린 입금이 있으면 음수 현금을 만들지 않고 "입금이나 환전을 먼저 기록해 주세요"라고 안내해야 한다. (Task 4)
5. **숙성 중 로그인 만료:** 작성하던 결재서가 사라지지 않고, 다시 로그인하면 이어서 쓸 수 있어야 한다. (Task 7)

## 파일 구조

| 경로 | 책임 |
|---|---|
| `supabase/migrations/0001_company.sql` | 회사, 사규, 창업 |
| `supabase/migrations/0002_capital.sql` | 입출금, 현재가, 환율, 기준가, 현황 |
| `supabase/migrations/0003_proposals.sql` | 결재서와 승인 |
| `supabase/migrations/0004_trades.sql` | 매매, 취소, 분할 |
| `supabase/migrations/0005_access.sql` | RLS와 실행 권한 |
| `tests/db/harness.ts`, `tests/db/auth-stub.sql` | 임시 Postgres와 Supabase 인증 흉내 |
| `tests/db/*.test.ts` | 규칙 테스트 |
| `src/data/types.ts`, `api.ts`, `errors.ts` | 타입, 서버 호출, 오류 문구 |
| `src/data/useCompany.ts` | 화면 전체가 쓰는 데이터 묶음 |
| `src/pages/*.tsx` | 로그인, 창업, 결재실, 사규집, 매매 기록, 자본금 |
| `src/office/briefing.ts` | 데이터 → 직원 대사와 사건(순수 함수) |
| `src/game/*` | 기존 엔진. 표현만 담당 |

모든 서버 함수는 `security definer`, `set search_path = ''`이고, 시작할 때 `auth.uid()`의 회사 행을 `for update`로 잠근다. 실패하면 `message`에 아래 코드, `detail`에 JSON 값을 담아 예외를 낸다.

`not_signed_in` `no_company` `already_founded` `invalid_input` `rules_window_closed` `incomplete` `over_position_limit` `insufficient_cash` `insufficient_shares` `stale_price` `buying_blocked` `not_matured` `expired` `wrong_status` `holding_memo_required` `cash_record_missing` `has_later_records`

---

### Task 1: 테스트 환경, 회사, 사규

**Files:**
- Create: `supabase/migrations/0001_company.sql`, `tests/db/harness.ts`, `tests/db/auth-stub.sql`, `tests/db/company.test.ts`, `vitest.config.ts`
- Modify: `package.json` (`"test": "vitest run"`, 개발 의존성 `vitest pg @types/pg`)

**Interfaces — Produces:**
- 표 `companies(user_id pk, name, founded_at, peak_reset_at)`, `rule_sets(id, user_id, version, max_position_pct, maturation_hours, drawdown_pct, approval_valid_days, price_valid_days, effective_at)`
- `is_rule_window(ts timestamptz) returns boolean`
- `current_rules(p_user uuid) returns rule_sets`
- `found_company(p_name text, p_rules jsonb) returns uuid`: 현금과 승계 종목은 Task 2와 4에서 각 함수로 넣는다.
- `amend_rules(p_rules jsonb) returns integer`(새 version)
- 테스트용 `withDb(): { admin: Client; as(userId: string): Promise<Client> }`, `rpc(client, name, args): Promise<any>`, `expectCode(promise, code)`

- [ ] **Step 1: 테스트 환경 작성.** `harness.ts`는 `/usr/lib/postgresql/16/bin`의 `initdb`와 `pg_ctl`을 `postgres` 사용자로 실행해 임시 폴더와 빈 포트에 서버를 띄우고, `auth-stub.sql`(역할 `anon`, `authenticated`, 스키마 `auth`, `auth.uid()`는 `request.jwt.claim.sub`를 읽음)과 모든 마이그레이션을 순서대로 적용한다. `as()`는 `set role authenticated` 상태의 연결을 준다. 끝나면 자신이 띄운 서버만 종료한다.
- [ ] **Step 2: 실패하는 테스트 작성**

```ts
test("분기 첫 7일만 사규를 고칠 수 있다 (한국 시각)", async () => {
  for (const [ts, open] of [
    ["2027-01-01T00:00:00+09:00", true], ["2027-01-07T23:59:59+09:00", true],
    ["2027-01-08T00:00:00+09:00", false], ["2026-12-31T23:59:59+09:00", false],
    ["2027-02-01T12:00:00+09:00", false],
  ] as const) expect(await scalar("select is_rule_window($1)", [ts])).toBe(open);
});
test("기본 사규로 창업하고 두 번 창업할 수 없다", async () => {
  await rpc(me, "found_company", { p_name: "나무투자", p_rules: {} });
  expect(await rules(me)).toMatchObject({ version: 1, max_position_pct: "10", maturation_hours: 24,
    drawdown_pct: "15", approval_valid_days: 7, price_valid_days: 7 });
  await expectCode(rpc(me, "found_company", { p_name: "또", p_rules: {} }), "already_founded");
});
test("숙성 시간은 24시간보다 짧게 정할 수 없다", () =>
  expectCode(rpc(other, "found_company", { p_name: "급한투자", p_rules: { maturation_hours: 1 } }), "invalid_input"));
```

- [ ] **Step 3:** `npm test -- tests/db/company.test.ts` 실행. 함수가 없어 FAIL.
- [ ] **Step 4: `0001_company.sql` 구현.** 허용 범위: 비중과 감소율은 0 초과 100 이하, 숙성 24~168시간, 유효 기간 1~30일. `amend_rules`는 창 밖이면 `rules_window_closed`를 내고, 창 안이면 새 version 행을 더한다.
- [ ] **Step 5:** 같은 명령으로 PASS 확인.
- [ ] **Step 6:** 커밋 `회사와 사규 저장 구조 추가`

### Task 2: 현금, 현재가, 기준가

**Files:** Create `supabase/migrations/0002_capital.sql`, `tests/db/capital.test.ts`

**Interfaces:**
- Consumes: Task 1의 표와 테스트 도구
- Produces:
  - 표 `trades(id, user_id, proposal_id, kind, ticker, trade_date, quantity, price, fee, tax, fx_rate, accident_codes text[], accident_note, request_id, created_at, canceled_at, cancel_reason)`. `kind`는 `buy|sell|inherited|split`. 이 작업에서는 표만 만든다.
  - 표 `cash_flows(id, user_id, kind, usd_amount, krw_amount, fx_rate, fee_usd, occurred_on, units_delta, request_id, created_at, canceled_at, cancel_reason)`. `kind`는 `deposit|withdrawal|dividend`
  - 표 `prices(id, user_id, ticker, price, price_date, batch_id, created_at, voided_at)`, `fx_rates(id, user_id, krw_per_usd, rate_date, created_at)`, `nav_points(id, user_id, equity, units, nav, cause, batch_id, created_at, voided_at)`, `drawdown_reviews(id, user_id, body, nav, peak, created_at)`
  - `record_cash_flow(p_flow jsonb, p_request_id uuid) returns cash_flows`, `cancel_cash_flow(p_id bigint, p_reason text)`
  - `record_prices(p_prices jsonb, p_price_date date, p_request_id uuid)`: `[{ticker, price}]`를 한 번에 저장하고 기준가 점은 하나만 만든다. `void_last_prices(p_reason text)`
  - `record_fx_rate(p_rate numeric, p_date date)`, `file_drawdown_review(p_body text)`
  - `company_status() returns jsonb`: `{cash, equity, equity_krw, fx_date, nav, peak, all_time_peak, drawdown_pct, buy_blocked, positions:[{ticker, quantity, avg_cost, price, price_date, price_stale, value, weight_pct, over_limit}]}`. 금액은 문자열이다.
  - 내부용 `_add_nav_point(p_user uuid, p_cause text, p_batch uuid)`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("입금과 출금은 기준가를 바꾸지 않는다", async () => {
  await deposit(me, "10000"); expect((await status(me)).nav).toBe("1000.000000");
  await deposit(me, "5000"); await withdraw(me, "3000");
  expect(await status(me)).toMatchObject({ nav: "1000.000000", cash: "12000.00", drawdown_pct: "0.00" });
});
test("현금보다 많이 출금할 수 없다", () => expectCode(withdraw(me, "999999"), "insufficient_cash"));
test("15% 줄면 매수가 멈추고 점검서를 쓰면 풀린다", async () => {
  await holding(me, "AAA", "100", "100"); await prices(me, { AAA: "85" }); // 현금 없음, 자산 전부 AAA
  expect(await status(me)).toMatchObject({ drawdown_pct: "15.00", buy_blocked: true });
  await rpc(me, "file_drawdown_review", { p_body: "한 종목에 몰았다" });
  expect(await status(me)).toMatchObject({ drawdown_pct: "0.00", buy_blocked: false, all_time_peak: "1000.000000" });
});
test("현재가 오타를 취소하면 가짜 최고점도 사라진다", async () => {
  await prices(me, { AAA: "10000" }); await rpc(me, "void_last_prices", { p_reason: "오타" });
  expect(await status(me)).toMatchObject({ all_time_peak: "1000.000000", buy_blocked: false });
});
test("환율만 바뀌면 비중과 감소율은 그대로다", async () => {
  const a = await status(me); await fx(me, "1500"); const b = await status(me);
  expect([b.drawdown_pct, b.positions, b.equity]).toEqual([a.drawdown_pct, a.positions, a.equity]);
});
```

  각 테스트는 새 회사로 시작한다. `holding`은 관리자 연결로 `inherited` 행, 첫 현재가, 기준가 점을 넣는 테스트 도우미다.
- [ ] **Step 2:** `npm test -- tests/db/capital.test.ts` → FAIL
- [ ] **Step 3: 구현.** 기준가는 첫 자금이 들어올 때 1000이다. 외부 자금은 `units_delta = 금액 / 직전 기준가`로 좌수만 바꾸고, 배당, 수수료, 세금은 기준가에 반영한다. 환전 수수료는 받은 달러에서 이미 빠진 값으로 보고 기록만 한다. 현재가는 `price_date`, `created_at` 순으로 가장 최근 것을 쓴다. `void_last_prices`는 그 뒤에 다른 기록이 있으면 `has_later_records`를 낸다. 최고점은 `peak_reset_at` 이후의 취소되지 않은 점 중 최댓값이고, 점검서를 내면 현재 점에서 다시 시작한다.
- [ ] **Step 4:** PASS 확인
- [ ] **Step 5:** 커밋 `현금, 현재가, 기준가 계산 추가`

### Task 3: 결재

**Files:** Create `supabase/migrations/0003_proposals.sql`, `tests/db/proposals.test.ts`

**Interfaces:**
- Consumes: `company_status()`, `current_rules()`
- Produces:
  - 표 `proposals(id uuid, user_id, side, ticker, company_name, status, amount_usd, max_price_usd, quantity, memo jsonb, exit_condition_id text, rule_version, submitted_at, ready_at, approved_at, expires_at, approval_answer, created_at, updated_at)`. `status`는 `draft|submitted|approved|filled|rejected|withdrawn`
  - 표 `proposal_events(id, proposal_id, user_id, kind, note, created_at)`, `holding_memos(user_id, ticker, memo jsonb, updated_at)`
  - 매수 `memo`: `{reasons:[3], why_now, why_price, why_size, bear_cases:[{risk, answer}×3], exit_conditions:[{id, text}≥1], worst_loss_usd, worst_impact, no_debt:true, understand:true}`
  - 매도 `memo`: `{reason}`. 보유 메모: `{reasons:[3], exit_conditions:[…]}`
  - `save_draft(p_id uuid, p_draft jsonb) returns uuid`, `submit_proposal(p_id uuid)`, `revise_proposal(p_id uuid)`, `approve_proposal(p_id uuid, p_answer text)`, `close_proposal(p_id uuid, p_action text, p_note text)`. `p_action`은 `reject|withdraw|filled`
  - `save_holding_memo(p_ticker text, p_memo jsonb)`
  - `company_status()`에 `available_cash`와 `exit_conditions`(종목별)를 더한다.

- [ ] **Step 1: 실패하는 테스트 작성.** `ago(id, 간격)`은 관리자 연결로 `submitted_at`과 `ready_at`을 과거로 옮긴다.

```ts
test("23시간 59분에는 안 되고 24시간에는 승인된다", async () => {
  const id = await submitBuy(me, { amount_usd: "1000" });       // 순자산 10000
  await ago(id, "23 hours 59 minutes"); await expectCode(approve(me, id), "not_matured");
  await ago(id, "24 hours"); expect((await approve(me, id)).status).toBe("approved");
});
test("정확히 10%는 통과하고 1센트만 넘어도 반려된다", async () => {
  await submitBuy(me, { amount_usd: "1000.00" });
  await expectCode(submitBuy(other, { amount_usd: "1000.01" }), "over_position_limit");
});
test("미체결 승인을 합쳐 비중과 현금을 검사한다", async () => {
  await approved(me, { ticker: "AAA", amount_usd: "600" });
  await expectCode(submitBuy(me, { ticker: "AAA", amount_usd: "401" }), "over_position_limit");
});
test.each(["reasons", "why_now", "why_price", "why_size", "bear_cases", "exit_conditions", "worst_loss_usd",
  "worst_impact", "no_debt", "understand"])("%s 칸이 비면 반려된다", (key) =>
  expectCode(submitBuy(me, { memo: omit(fullMemo, key) }), "incomplete"));
test("제출한 결재서를 고치면 24시간을 다시 센다", async () => {
  const id = await submitBuy(me); await ago(id, "25 hours");
  await rpc(me, "revise_proposal", { p_id: id }); await rpc(me, "submit_proposal", { p_id: id });
  await expectCode(approve(me, id), "not_matured");
});
test("매도 조건에 해당하면 바로, 아니면 24시간 뒤에 승인된다", async () => {
  expect((await approve(me, await submitSell(me, { exit_condition_id: "c1" }))).status).toBe("approved");
  await expectCode(approve(me, await submitSell(me, {})), "not_matured");
});
test("보유 수량을 소수점까지 검사한다", () =>
  expectCode(submitSell(me, { quantity: "10.000001" }), "insufficient_shares")); // 보유 10
```

  추가로 `stale_price`(보유 종목 현재가 8일 전), `buying_blocked`(15% 감소), `holding_memo_required`(메모 없는 승계 종목 추가 매수), 한 줄 답변이 공백일 때 `incomplete`를 각각 `expectCode`로 확인한다.
- [ ] **Step 2:** `npm test -- tests/db/proposals.test.ts` → FAIL
- [ ] **Step 3: 구현.** 제출과 승인은 같은 내부 함수 `_check_proposal(p proposals)`를 호출한다. 미체결 금액은 만료되지 않은 승인 건의 `amount_usd − 체결액`이고, 신청 중인 자신은 두 번 세지 않는다. 티커는 대문자로 바꾸고 `^[A-Z][A-Z0-9.-]{0,9}$`만 받는다. "승인 가능"과 "만료"는 저장하지 않고 시각으로 판단한다.
- [ ] **Step 4:** PASS 확인
- [ ] **Step 5:** 커밋 `매수와 매도 결재 규칙 추가`

### Task 4: 매매 기록

**Files:** Create `supabase/migrations/0004_trades.sql`, `tests/db/trades.test.ts`

**Interfaces:**
- Consumes: Task 2의 `trades` 표, Task 3의 결재서
- Produces:
  - `record_trade(p_trade jsonb, p_request_id uuid) returns trades`. `p_trade`: `{kind: buy|sell, proposal_id?, ticker, trade_date, quantity, price, fee, tax, fx_rate, accident_note?}`
  - `record_inherited(p_holdings jsonb, p_request_id uuid)`: `[{ticker, quantity, avg_cost, price}]`
  - `record_split(p_ticker text, p_ratio numeric, p_date date, p_request_id uuid)`, `cancel_trade(p_id bigint, p_reason text)`
  - 사고 코드 `no_approval` `before_approval` `expired` `over_amount` `over_price`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("승인 범위 안의 매매는 사고가 아니다", async () =>
  expect((await buy(me, { proposal_id: id, quantity: "10", price: "100" })).accident_codes).toEqual([]));
test("결재 없는 매매도 저장되고 사고로 표시된다", async () =>
  expect((await buy(me, { accident_note: "급등해서 따라 샀다" })).accident_codes).toEqual(["no_approval"]));
test("사고인데 사유가 없으면 사유를 요구한다", () => expectCode(buy(me, {}), "incomplete"));
test("나눠 체결한 합계로 금액 초과를 판단한다", async () => {
  await buy(me, { proposal_id: id, quantity: "6", price: "100" });                       // 승인 1000
  const t = await buy(me, { proposal_id: id, quantity: "5", price: "100", accident_note: "더 샀다" });
  expect(t.accident_codes).toEqual(["over_amount"]);
});
test("같은 요청을 두 번 보내도 한 건이다", async () => {
  const r = randomUUID(); const [a, b] = await Promise.all([buy(me, t, r), buy(me2, t, r)]); // 같은 사용자, 연결 2개
  expect(a.id).toBe(b.id);
});
test("기록된 현금보다 큰 매수는 입금 기록을 먼저 요구한다", () =>
  expectCode(buy(me, { quantity: "1000", price: "1000", accident_note: "x" }), "cash_record_missing"));
test("10대 1 분할 뒤에도 평가액과 기준가가 같다", async () => {
  const a = await status(me); await split(me, "AAA", "10"); const b = await status(me);
  expect([b.equity, b.nav]).toEqual([a.equity, a.nav]);
  expect(b.positions[0]).toMatchObject({ quantity: "100", price: "10" }); // 전: 10주, 100달러
});
test("이미 판 수량의 매수 기록은 취소할 수 없다", () =>
  expectCode(rpc(me, "cancel_trade", { p_id: soldBuyId, p_reason: "실수" }), "insufficient_shares"));
```

  추가로 `over_price`, `expired`, `before_approval`, 보유량을 넘는 매도의 `insufficient_shares`를 각각 확인한다.
- [ ] **Step 2:** `npm test -- tests/db/trades.test.ts` → FAIL
- [ ] **Step 3: 구현.** 승인 기간은 `approved_at`과 `expires_at`을 뉴욕 날짜로 바꿔 체결일과 비교한다. 수수료는 승인 금액 초과 판정에서 뺀다. 미래 체결일은 `invalid_input`이다. 매매가 저장되면 체결 단가를 체결일의 현재가로 넣고 기준가 점을 만든다. 승계 종목은 현물 입금으로 보아 좌수를 발행한다. 분할은 늘어난 수량을 `split` 행에 넣고 현재가를 비율로 나눈 새 가격 행을 만든다. 취소하면 연결된 결재서가 `filled`일 때 `approved`로 되돌린다.
- [ ] **Step 4:** `npm test` 전체 PASS 확인
- [ ] **Step 5:** 커밋 `매매 기록과 사고 표시 추가`

### Task 5: 접근 권한과 Supabase 적용

**Files:** Create `supabase/migrations/0005_access.sql`, `tests/db/access.test.ts`

**Interfaces — Produces:** 모든 표는 `authenticated`가 본인 행만 `select`한다. 이름이 `_`로 시작하지 않는 함수만 `authenticated`가 실행한다. `anon`은 아무것도 못 한다.

- [ ] **Step 1: 실패하는 테스트 작성.** `information_schema`에서 public 표와 함수를 전부 읽어 돌린다. 새 표를 빠뜨려도 잡힌다.

```ts
test.each(tables)("%s: 남의 행은 안 보이고 직접 쓸 수 없다", async (t) => {
  expect(await count(other, t)).toBe(0);
  for (const sql of [`insert into ${t} default values`, `update ${t} set user_id = user_id`, `delete from ${t}`])
    await expect(me.query(sql)).rejects.toThrow(/permission denied/);
});
test("로그인하지 않으면 읽기와 실행이 모두 막힌다", async () => { /* 모든 표 select, 모든 함수 has_function_privilege('anon', …) = false */ });
test("내부 함수는 직접 부를 수 없다", async () => { /* _로 시작하는 함수 has_function_privilege('authenticated', …) = false */ });
test("다른 사람의 결재서는 승인할 수 없다", () => expectCode(approve(other, myProposalId), "invalid_input"));
```

- [ ] **Step 2:** FAIL 확인 → `0005_access.sql` 구현 → `npm test` 전체 PASS 확인
- [ ] **Step 3: 실제 프로젝트에 적용.** `list_tables`로 비어 있는지 다시 보고, `apply_migration`으로 0001~0005를 순서대로 적용한다. `get_advisors`의 `security`에서 의도한 `security definer` 안내 말고 경고가 없어야 한다.
- [ ] **Step 4: 대표에게 요청.** Supabase Authentication에서 (1) 신규 가입 끄기 (2) 본인 계정 하나 만들기. 비밀번호는 대화창에 적지 않게 안내한다.
- [ ] **Step 5:** 커밋 `본인만 읽고 쓰는 권한 규칙 추가`

### Task 6: 로그인, 창업, 사규집

**Files:**
- Create: `src/data/{types,api,errors,supabase}.ts`, `src/data/useCompany.ts`, `src/data/fakeApi.ts`, `src/pages/{Login,Founding,Rulebook}.tsx`, `src/Shell.tsx`, `src/pages.css`, `.env.example`, `tests/ui/{api,founding}.test.tsx`
- Modify: `src/main.tsx`(`<Shell/>` 렌더), `package.json`(`@supabase/supabase-js`, 개발용 `jsdom @testing-library/react @testing-library/user-event`), `.gitignore`(`.env.local`)

**Interfaces — Produces:**
- `interface Api`: Task 1~4의 공개 함수를 camelCase로 하나씩 둔다. 예: `approveProposal(id: string, answer: string): Promise<Proposal>`. 여기에 `load(): Promise<CompanyData | null>`, `exportAll(): Promise<Backup>`, `signIn(email, password)`, `signOut()`을 더한다. `createSupabaseApi(client): Api`, 테스트용 `createFakeApi(seed): Api`
- `CompanyData = { company, rules: RuleSet[], status: CompanyStatus, proposals: Proposal[], trades: Trade[], cashFlows: CashFlow[] }`. 금액 필드는 모두 `string`
- `useCompany(): { data, loading, error, refresh(), api }`
- `errorMessage(e: unknown): string`
- `Shell`의 주소 탭: `#office #approvals #rules #trades #capital`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("API 인자 이름이 DB 함수와 일치한다", async () => { /* 임시 Postgres의 pg_proc 인자 이름과 createSupabaseApi가 client.rpc에 넘긴 키를 함수마다 비교 */ });
test("모든 오류 코드에 한국어 문구가 있다", () => { for (const c of ERROR_CODES) expect(errorMessage({ message: c })).toMatch(/[가-힣]/); });
test("연결이 안 되면 프로젝트가 멈췄을 가능성을 안내한다", () =>
  expect(errorMessage(new TypeError("Failed to fetch"))).toContain("Supabase 프로젝트가 일시 중지"));
test("창업하면 현금과 승계 종목까지 저장하고 대표실로 간다", async () => { /* 이름, 10000달러, 13500000원, AAPL 3주 입력 → foundCompany, recordCashFlow, recordInherited 호출 순서와 값, #office 이동 */ });
test("창업 중간에 실패하면 남은 단계부터 이어 간다", async () => { /* recordCashFlow 1회 실패 → 다시 누르면 foundCompany는 1번만 호출, 같은 request_id 재사용 */ });
```

- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3: 구현.** 환경 변수는 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` 두 개다. 화면은 기존 `win`, `btn`, `mini-badge` 스타일을 쓴다. 사규집은 창이 닫혀 있으면 "다음 개정 가능일"을 보여준다.
- [ ] **Step 4:** `npm test && npm run build` 통과 확인
- [ ] **Step 5:** 커밋 `로그인, 창업, 사규집 화면 추가`

### Task 7: 결재실

**Files:** Create `src/pages/approvals/{ApprovalRoom,BuyForm,SellForm,ProposalView}.tsx`, `src/pages/approvals/state.ts`, `tests/ui/approvals.test.tsx`

**Interfaces — Produces:** `displayState(p: Proposal, now: Date): "작성 중"|"숙성 중"|"승인 가능"|"승인됨"|"만료"|"체결 완료"|"반려"|"철회"`, `missingFields(d: Draft): string[]`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("상태 이름은 시각에 따라 바뀐다", () => {
  expect(displayState(sub({ ready_at: "2026-12-25T00:00:00Z" }), new Date("2026-12-24T23:59:59Z"))).toBe("숙성 중");
  expect(displayState(sub({ ready_at: "2026-12-25T00:00:00Z" }), new Date("2026-12-25T00:00:00Z"))).toBe("승인 가능");
});
test("빈칸은 담당 임원이 짚어 준다", () => { /* 망할 이유 2개만 입력 → "반대 심사역" 이름과 "망할 이유가 1개 더 필요합니다" */ });
test("승인 전에 전문과 마지막 질문을 보여준다", () => { /* "직원이 이 근거로 회사 돈을 쓰겠다고 하면 결재해 줄까?" 표시, 답이 비면 승인 버튼 비활성 */ });
test("저장에 실패하면 입력이 남고 저장됨으로 표시하지 않는다", () => { /* saveDraft 실패 → 입력값 유지, "저장하지 못했습니다" 표시, "저장됨" 없음 */ });
test("로그인이 만료돼도 쓰던 글이 돌아온다", () => { /* 입력 → not_signed_in → 다시 마운트 → 입력값 복원 */ });
```

- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3: 구현.** 입력을 멈추고 1초 뒤 자동 저장한다. 서버 저장이 확인될 때까지 `localStorage["office.draft.<id>"]`에 사본을 둔다. 승인 가능 → 숙성 중 → 작성 중 → 지난 결재 순으로 보여준다.
- [ ] **Step 4:** `npm test && npm run build` 통과 확인
- [ ] **Step 5:** 커밋 `결재실 화면 추가`

### Task 8: 매매 기록, 자본금, 백업

**Files:** Create `src/pages/{Trades,Capital}.tsx`, `src/data/backup.ts`, `tests/ui/trades.test.tsx`

**Interfaces — Produces:** `backupFile(b: Backup): { name: string; blob: Blob }`. 이름은 `office-backup-YYYY-MM-DD.json`(한국 날짜), 내용은 `{format: 1, exported_at, tables: {...전체 표}}`

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("승인된 결재서를 고르면 종목이 채워진다", () => { /* AAPL 결재서 선택 → 티커 AAPL, 읽기 전용 */ });
test("결재 없는 매매는 담담하게 사유를 묻는다", () => { /* "결재 없이 매매" 선택 → 사유 칸, 저장 후 "기록해 주셔서 다행입니다" */ });
test("저장 버튼을 두 번 눌러도 요청 번호가 같다", () => { /* recordTrade 호출들의 requestId가 모두 같음 */ });
test("현재가가 50% 넘게 바뀌면 한 번 더 확인한다", () => { /* 100 → 1000 입력 → "정말 맞나요?" 확인 뒤에만 recordPrices */ });
test("한도를 넘은 종목은 위반이 아니라 알림으로 보인다", () => { /* over_limit → "주가 상승으로 한도 초과", "위반"이라는 말 없음 */ });
test("백업에 모든 표가 1000행을 넘어도 전부 들어 있다", () => { /* 1001행 가짜 응답을 나눠 읽어 1001행 */ });
```

- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3: 구현.** 매매 화면에 매수, 매도, 분할, 취소를 둔다. 자본금 화면에 입금, 출금, 배당, 현재가, 환율, 원인 점검서, 백업을 둔다. 원화 값 옆에는 환율 입력일을 붙인다.
- [ ] **Step 4:** `npm test && npm run build` 통과 확인
- [ ] **Step 5:** 커밋 `매매 기록과 자본금 화면, 백업 추가`

### Task 9: 픽셀 오피스 연결

**Files:**
- Create: `src/office/briefing.ts`, `tests/ui/{briefing,sim}.test.ts`
- Modify: `company.config.ts`(방 이름, 직원, `VACANT_DEPTS = ["brand","strategy2","reels","carousel","partner"]`, `PENDING_INTEGRATIONS` 삭제), `src/game/staff.ts`, `src/game/sim.ts`, `src/game/OfficeWorld.tsx`, `src/App.tsx`
- Delete: `src/game/report.ts`

**Interfaces — Produces:**
- `officeEvents(prev: CompanyData | null, next: CompanyData, now: Date): OfficeEvent[]`, `OfficeEvent = { key: string; deptId: string; text: string }`
- `briefing(data: CompanyData, now: Date): string[]`, `answer(question: string, data: CompanyData, now: Date): { deptId: string; text: string }`
- 엔진의 `announce(e: OfficeEvent): void`: 해당 팀장이 대표실로 와서 `text`를 말한다. 같은 `key`는 한 번만 한다.

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
test("승인 가능해진 결재서는 투자위원장이 한 번만 보고한다", () => { /* ready 시각 전후 비교 → [{deptId:"strategy1", text에 "AAPL"과 "승인 가능"}], 같은 데이터로 다시 부르면 [] */ });
test("사고 기록은 감사실이 보고한다", () => { /* accident_codes 있는 새 매매 → deptId "review" */ });
test("비중 답변은 실제 숫자만 말한다", () => expect(answer("AAPL 비중", data, now)).toEqual({ deptId: "ops", text: "AAPL 비중은 8.20%입니다. 사규 한도는 10%입니다." }));
test("모르는 말에는 할 수 있는 질문을 알려준다", () => expect(answer("썸네일 만들어줘", data, now).text).toContain("현황"));
test("공실이 있어도 엔진이 10분 동안 멈추지 않는다", () => { const c = new Company(); for (let i = 0; i < 6000; i++) c.tick(0.1); });
test("화면에 예전 콘텐츠 회사 문구가 없다", () => { /* src와 company.config.ts에서 썸네일|릴스|대본|인스타 검색 → 크레딧 외 0건 */ });
```

- [ ] **Step 2:** FAIL 확인
- [ ] **Step 3: 구현.** `sim.ts`의 `command`는 회의 소집, 집중 모드, 자리 복귀만 남기고 나머지 말은 `answer()`로 보낸다. `assign`, `assignAll`, `orderScene`, 연동 대기 분기, 배속 버튼을 없앤다. `orderScene`의 보고 부분(대표실로 걷기, 자리 하나를 차례로 쓰기)은 `announce`에서 그대로 쓴다. `clockText()`는 실제 한국 시각을 준다. 공실은 책상만 어둡게 그리고 `DEPT_LEAD`를 찾지 않는다. 대시보드의 예시 결과물과 연동 목록은 자본금 요약과 비서실 브리핑으로 바꾼다.
- [ ] **Step 4:** `npm test && npm run build` 통과 확인
- [ ] **Step 5:** 커밋 `픽셀 오피스를 실제 투자 기록에 연결`

### Task 10: 휴대폰 화면, 전체 확인, 안내 문서

**Files:** Create `tests/e2e/office.mjs`, `vercel.json`. Modify `src/pages.css`, `src/Shell.tsx`, `README.md`, `index.html`(제목과 설명, `noindex`)

- [ ] **Step 1: 전체 흐름 확인 스크립트 작성.** `VITE_FAKE_API=1`로 띄운 개발 서버에 Playwright로 접속한다. 운영 빌드에는 `fakeApi`가 들어가지 않는지 `dist`에서 검색해 확인한다. PC(1440×900)에서 창업하고 매수 결재서를 제출한 뒤, 같은 데이터로 휴대폰(390×844)에서 승인하고 매매를 기록한다. 휴대폰 첫 화면이 결재실이고, 모든 탭에서 `document.documentElement.scrollWidth <= innerWidth`이고, 콘솔 오류가 0건이어야 한다.
- [ ] **Step 2:** `node tests/e2e/office.mjs` → FAIL 확인
- [ ] **Step 3: 구현.** 720px 이하에서 기본 탭은 `#approvals`, 탭 줄은 화면 아래 고정, 누르는 곳은 높이 44px 이상으로 한다. `vercel.json`에는 `X-Robots-Tag: noindex`와 `Cache-Control` 설정만 둔다.
- [ ] **Step 4:** `npm test && npm run build && node tests/e2e/office.mjs` 통과 확인. 화면 사진을 직접 보고 겹침과 잘림을 고친다.
- [ ] **Step 5: README 갱신.** 실행 방법, 환경 변수, 계정 만들기, 백업, 무료 요금제 일시 중지 안내를 쓴다.
- [ ] **Step 6:** 커밋 `휴대폰 화면과 전체 흐름 확인 추가` 후 작업 브랜치에 푸시
- [ ] **Step 7: 대표 확인.** 대표가 실제 계정으로 로그인해 창업까지 해 본다. 이 단계 전에는 실제 로그인 검증이 끝났다고 말하지 않는다. Vercel 배포는 승인을 받은 뒤 진행한다.
