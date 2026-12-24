# 회사 키우기 2차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 월 결산과 원칙 점수로 방과 직급이 열리고, 순자산으로 건물이 커지는 성장 게임을 더한다.

**Architecture:** 점수, 건물, 승진은 새 Postgres 함수가 판정해 표에 보관한다. 화면은 `growth_status()`와 새 표를 읽어 "회사 성장" 화면과 픽셀 오피스에 보여준다. 이미 적용된 마이그레이션 0001~0005는 고치지 않고 0006, 0007을 더한다.

**Tech Stack:** Vite 8, React 19, TypeScript 5.9, Supabase(Postgres 17), Vitest, `pg`, 기본 설치된 Playwright. 새 패키지는 넣지 않는다.

**Spec:** `docs/superpowers/specs/2026-12-24-company-growth-design.md`

## Global Constraints

- Supabase 프로젝트는 `office`, ref `rtrmdapleophqikpkleu`만 쓴다.
- `0001`~`0005` 마이그레이션은 실제 서버에 적용됐으므로 한 글자도 고치지 않는다.
- 월 점수는 결산 40, 복기 30, 사고 처리 30으로 항상 100점 만점이다. 매매 횟수, 수익률, 입금액은 점수에 넣지 않는다.
- 사고가 있어도 재발 방지책을 모두 쓰면 무사고와 같은 30점이다.
- 매수, 매도, 가격 상승에는 축하 연출을 넣지 않는다. 점수, 건물, 직급은 줄어들지 않는다.
- 월과 분기는 `Asia/Seoul`로 가른다. 금액은 달러 `numeric`이고 JS 부동소수로 판정하지 않는다.
- 모든 쓰기는 `security definer`, `search_path=''` 함수로만 한다. 새 표에 본인 행만 읽는 RLS를 건다.
- 화면 문구는 한국어다. 새 직원도 기록에 있는 것만 말하며 AI를 쓰지 않는다.
- 휴대폰 아래 탭은 5개를 유지한다. 원본 크레딧(갓생맘 @godseng.mom)을 유지한다.
- 두 Vitest 실행, 또는 `npm test`와 `npm run e2e`를 동시에 돌리지 않는다(같은 Postgres를 쓴다).

## Review Focus

1. **두 기기에서 동시에 결산:** 결산은 한 줄, 첫 승진도 하나만 생겨야 한다. (Task 1)
2. **한국 시각 월 경계:** UTC로는 1월 31일이지만 서울은 2월 1일이면 1월을 결산할 수 있어야 한다. (Task 1)
3. **결산 뒤 늦게 적은 매도나 사고:** 사라지지 않고 다음 결산의 할 일로 나와야 한다. (Task 1)
4. **결산을 쓰다가 휴대폰 화면이 새로고침됨:** 쓰던 잔고와 메모가 남아 있어야 한다. (Task 4)
5. **방을 고르지 않고 앱을 닫음:** 승진은 남고, 다시 열면 방을 고를 수 있어야 한다. (Task 5)

## 파일 구조

| 경로 | 책임 |
|---|---|
| `supabase/migrations/0006_growth.sql` | 건물 목표, 복기, 재발 방지책, 월 결산, 접근 권한 |
| `supabase/migrations/0007_board.sql` | 이사회, 방 열기, 편지, 정원, `growth_status`, 접근 권한 |
| `src/data/growth.ts` | 직급·건물·방 이름, 교훈 순위, 연표 계산(순수 함수) |
| `src/pages/growth/GrowthPage.tsx` | 성장 화면의 틀과 목표 설정 |
| `src/pages/growth/Closing.tsx` | 월 결산 단계 |
| `src/pages/growth/Board.tsx` | 이사회와 방 고르기 |
| `src/pages/growth/Rooms.tsx` | 열린 방 5개의 내용 |
| `src/office/GrowthCard.tsx`, `src/office/Building.tsx` | 오피스 위쪽 카드, 건물 그림 |
| 수정: `src/data/{api,types,errors}.ts`, `src/Shell.tsx`, `src/office/{Office,briefing}`, `src/game/{sim,staff,world,OfficeWorld}`, `company.config.ts`, `src/pages.css` | 연결 |

---

### Task 1: 월 결산과 점수 (서버)

**Files:**
- Create: `supabase/migrations/0006_growth.sql`, `tests/db/growth.test.ts`
- Modify: `tests/db/helpers.ts`, `tests/db/access.test.ts`

**Interfaces:**
- Consumes: `_lock_company()`, `_fail`, `_cents`, `_text`, `_num`, `_ticker`, `_cash`, `_equity`, `_held`, `_positions`, `_last_nav`, `is_rule_window`, `current_rules`
- Produces (표):
  - `growth(user_id pk, goal_office, goal_floor, goal_hq numeric, building int default 0 check 0..3, garden jsonb default '{}')`
  - `trade_reviews(trade_id bigint pk, user_id, premise text in ('yes','partly','no'), followed_plan boolean, tag text, lesson text, created_at)`; tag는 `weak_reason, sold_early, sold_late, too_big, reacted_to_news, as_planned`
  - `accident_followups(trade_id bigint pk, user_id, prevention text, created_at)`
  - `promotions(id, user_id, source text in ('first_closing','board'), source_key text, room_id text null, earned_at, opened_at, unique(user_id, source_key), unique(user_id, room_id))`
  - `month_closings(id, user_id, month date, points_close, points_review, points_accident int, equity, cash, net_deposits, nav numeric, building int, broker jsonb, mismatch_note, note text, last_trade_id bigint, closed_at, unique(user_id, month))`
- Produces (함수):
  - `set_building_goals(p_goals jsonb) returns void`: `{office, floor, hq}`
  - `save_trade_review(p_trade_id bigint, p_review jsonb) returns void`: `{premise, followed_plan, tag, lesson}`
  - `save_accident_followup(p_trade_id bigint, p_prevention text) returns void`
  - `close_month(p_month date, p_input jsonb) returns month_closings`: `{cash, holdings:[{ticker, quantity}], mismatch_note?, note}`. 안에서 `_close_month(p_user uuid, p_month date, p_input jsonb, p_now timestamptz)`를 부른다. 테스트는 이 안쪽 함수로 시각을 정한다.
  - `_net_deposits(p_user uuid) returns numeric`: 입금 − 출금 + 승계 종목의 등록 당시 평가액. 배당은 넣지 않는다.
  - `_closable_month(p_user uuid, p_now timestamptz) returns date`: 서울 기준 지난달. 창업한 달보다 앞이거나 이미 결산했으면 null
  - `_to_review(p_user uuid) returns setof bigint`, `_to_follow_up(p_user uuid) returns setof bigint`: 마지막 결산의 `last_trade_id` 뒤에 기록했고, 취소하지 않았고, 아직 쓰지 않은 매도와 사고
- 새 오류 코드: `goals_required`, `closing_window`, `goals_order`

- [ ] **Step 1: `tests/db/helpers.ts`에 `closeMonth(db, u, month, over, now)`와 `reviewTrade(u, id, over)`를 더하고 실패하는 테스트를 쓴다**

  각 테스트의 이름과 확인할 값:
  - `목표는 낮은 순서로 하나씩 커야 한다`: `{office:"200", floor:"100", hq:"300"}` → `goals_order`; 첫 목표가 지금 순자산 이하 → `goals_order`
  - `목표는 처음 한 번은 언제든, 그 뒤에는 분기 첫 7일에만 바꾼다`: 오늘이 기간 밖이면 두 번째 호출이 `rules_window_closed`, 기간 안이면 성공. 이미 이룬 목표를 바꾸면 `goals_order`
  - `목표가 없으면 결산할 수 없다` → `goals_required`
  - `매매가 없는 달도 만점이다`: 점수 `[40, 30, 30]`
  - `복기를 쓰지 않은 매도가 있으면 복기 점수만 없다`: `[40, 0, 30]`; 매도 2건 가운데 1건만 써도 0; 모두 쓰면 `[40, 30, 30]`
  - `사고가 있어도 재발 방지책을 쓰면 무사고와 같다`: 쓰기 전 `[40, 30, 0]`, 쓴 회사는 `[40, 30, 30]`
  - `결재 없는 매도는 복기와 재발 방지책이 모두 필요하다`
  - `취소한 매매는 할 일에서 빠진다`
  - `매매를 많이 해도 100점을 넘지 않는다`: 매도 10건을 모두 복기해도 합계 100
  - `결산 뒤에 적은 매도는 다음 결산의 할 일이 된다`
  - `서울 시각으로 달을 가른다`: 1월에 창업, `now = 2027-01-31T15:00:00Z`면 `2027-01-01` 결산 성공, `14:59:59Z`면 `closing_window`
  - `지난달만 결산할 수 있다`: 두 달 전, 이번 달, 창업 전 달은 모두 `closing_window`
  - `같은 달을 두 연결에서 동시에 결산해도 한 줄이다`: `Promise.all` 두 호출이 같은 id를 돌려주고 `promotions`도 1줄
  - `잔고가 다르면 이유가 필요하다`: 현금 1센트 차이, 수량 차이, 증권사에만 있는 종목, 빠뜨린 보유 종목이 각각 `incomplete`(fields에 `mismatch_note`)이고, 이유를 쓰면 성공
  - `오래된 현재가로는 결산할 수 없다` → `stale_price`
  - `건물은 결산할 때만 커지고 줄지 않는다`: 현재가를 올린 직후 `building` 0 → 결산 뒤 1 → 전액 출금 뒤 다음 결산에도 1. 목표와 정확히 같으면 승급
  - `넣은 돈에 승계 종목은 들어가고 배당은 들어가지 않는다`
  - `첫 결산은 승진 하나를 남기고 두 번째 결산은 남기지 않는다`
  - `결산 뒤 매매를 취소해도 점수는 그대로다`
  - `access.test.ts`: 다른 사용자는 새 표를 읽지 못하고, 남의 매매에 복기를 쓰면 `invalid_input`, 로그인하지 않으면 새 함수를 부를 수 없고, `_close_month`는 로그인해도 부를 수 없다

- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/db/growth.test.ts tests/db/access.test.ts` · Expected: 새 테스트가 "function … does not exist" 또는 "relation … does not exist"로 실패

- [ ] **Step 3: `0006_growth.sql`을 쓴다**

  결산은 회사 행을 잠근 뒤 이미 있는 달이면 그 행을 돌려준다. 점수의 `last_trade_id`는 그 순간의 가장 큰 매매 번호다. 파일 끝에서 새 표마다 RLS와 `본인만 읽기` 정책을 만들고, `anon`과 `authenticated`의 권한을 거둔 뒤 표 읽기와 공개 함수 실행만 `authenticated`에 준다.

- [ ] **Step 4: 통과를 확인한다.** Run: `npm test` · Expected: 모두 PASS

- [ ] **Step 5: Commit** `git commit -m "월 결산과 원칙 점수, 건물 승급 규칙"`

---

### Task 2: 이사회, 방, 편지, 성장 현황 (서버)

**Files:**
- Create: `supabase/migrations/0007_board.sql`, `tests/db/board.test.ts`
- Modify: `tests/db/access.test.ts`

**Interfaces:**
- Consumes: Task 1의 표와 `_closable_month`, `_to_review`, `_to_follow_up`, `_net_deposits`
- Produces (표):
  - `board_meetings(id, user_id, quarter date, points int, passed boolean, max_drawdown_pct numeric, held_at, unique(user_id, quarter))`
  - `letters(id, user_id, quarter date, body text, written_at, opens_at, unique(user_id, quarter))`: `opens_at`은 쓴 때부터 1년 뒤
- Produces (함수):
  - `hold_board(p_quarter date) returns board_meetings`: 안에서 `_hold_board(p_user, p_quarter, p_now)`
  - `open_room(p_promotion_id bigint, p_room text) returns void`: 방 id는 `brand, strategy2, reels, carousel, partner`
  - `write_letter(p_body text) returns void`: 서한실이 열려 있어야 한다
  - `save_garden(p_garden jsonb) returns void`: `{cat, decor:[...]}`; 정원이 열려 있어야 한다. cat은 `none, cheese, black, calico`, decor는 `tree, bench, light, pond`의 부분집합
  - `growth_status() returns jsonb`: `{goals: {office,floor,hq}|null, suggested_goals: {…}|null, building, rank, equity, net_deposits, closable_month|null, to_review: number[], to_follow_up: number[], board_quarter|null, open_promotion_id|null, rooms: string[], garden, can_change_goals: boolean}`. 금액은 문자열. `suggested_goals`는 순자산의 2·5·10배이고 순자산이 0이면 null. `rank`는 승진 횟수다.
- 새 오류 코드: `board_not_ready`, `room_locked`

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `분기 마지막 달을 결산해야 이사회가 열린다`: 1·2월만 결산 → `board_not_ready`, 3월 결산 뒤 성공
  - `다음 분기 말까지만 열 수 있다`: 1분기 이사회는 서울 6월 30일 23:59 성공, 7월 1일 0:00 `board_not_ready`
  - `240점이면 승진하고 239점 이하는 승진하지 않는다`: 결산 3번에 못 받은 30점 항목이 2개면 passed, 3개면 210점으로 passed false이고 승진 없음
  - `놓친 달은 0점으로 센다`: 두 달만 만점이면 200점, 승진 없음
  - `같은 분기 이사회를 동시에 두 번 열어도 승진은 하나다`
  - `승진은 모두 다섯 번까지다`: 여섯 번째 통과는 passed지만 `promotions`는 5줄
  - `승진 하나로 방 하나만 연다`: 같은 승진으로 두 번째 방 → `wrong_status`, 이미 연 방 → `invalid_input`, 남의 승진 → `invalid_input`, `finance` → `invalid_input`
  - `방이 닫혀 있으면 편지와 정원을 저장할 수 없다` → `room_locked`
  - `편지는 분기에 한 통이고 1년 뒤에 열린다`: 두 번째는 `wrong_status`
  - `분기 최대 하락을 기록한다`: 기준가 1000 → 900 → 950이면 `10.00`
  - `성장 현황`: 창업 직후 `goals null`, `suggested_goals`가 `{"20000","50000","100000"}`(순자산 10000), `closable_month null`, 전액 출금 회사는 `suggested_goals null`
  - `access.test.ts`에 새 표와 함수를 더한다

- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/db/board.test.ts` · Expected: FAIL, "does not exist"
- [ ] **Step 3: `0007_board.sql`을 쓴다.** 접근 권한 처리는 Task 1과 같은 방식이다.
- [ ] **Step 4: 통과를 확인한다.** Run: `npm test` · Expected: 모두 PASS
- [ ] **Step 5: Commit** `git commit -m "이사회와 승진, 방 열기 규칙"`

---

### Task 3: 서버 호출과 성장 계산 (화면 쪽)

**Files:**
- Create: `src/data/growth.ts`, `tests/ui/growth-data.test.ts`
- Modify: `src/data/api.ts`, `src/data/types.ts`, `src/data/errors.ts`, `tests/ui/api.test.ts`, `tests/ui/setup.ts`

**Interfaces:**
- Consumes: Task 1, 2의 표와 함수 이름
- Produces:
  - 타입 `GrowthStatus`, `MonthClosing`, `TradeReview`, `AccidentFollowup`, `Promotion`, `BoardMeeting`, `Letter`, `LessonTag`, `RoomId`
  - `CompanyData.growth: { status: GrowthStatus; closings: MonthClosing[]; tradeReviews: TradeReview[]; followups: AccidentFollowup[]; promotions: Promotion[]; boards: BoardMeeting[]; letters: Letter[] }`
  - `Api`: `setBuildingGoals(goals)`, `saveTradeReview(tradeId, review)`, `saveAccidentFollowup(tradeId, text)`, `closeMonth(month, input): Promise<MonthClosing>`, `holdBoard(quarter): Promise<BoardMeeting>`, `openRoom(promotionId, room)`, `writeLetter(body)`, `saveGarden(garden)`
  - `growth.ts`: `RANKS = ["수습 대표","대표","책임 대표","수석 대표","총괄 대표","회장"]`, `BUILDINGS = ["원룸","사무실","한 층","사옥"]`, `LESSONS: Record<LessonTag,string>`, `goalProgress(status): { next: string | null; goal: string | null; pct: number }`, `lessonRanking(reviews): { tag: LessonTag; count: number }[]`, `timeline(data): { at: string; icon: string; text: string }[]`, `quarterMonths(quarter: string): string[]`
  - `setup.ts`: `growthData(over)`; `companyData()`에 기본 `growth`를 넣는다

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `api.test.ts`: 새 함수마다 rpc 이름과 인자, `load()`가 `growth_status`와 새 표를 읽는지, 새 표 7개(`growth, trade_reviews, accident_followups, promotions, month_closings, board_meetings, letters`)가 모두 백업에 들어가는지
  - `goalProgress`: 순자산 34000, 다음 목표 50000이면 `{next:"한 층", goal:"50000", pct:68}`; 사옥이면 `{next:null, goal:null, pct:100}`; 목표를 넘었지만 결산 전이면 pct 100
  - `lessonRanking`: 많은 순서, `as_planned`는 실수가 아니므로 마지막
  - `timeline`: 창업, 건물이 바뀐 결산, 승진, 방을 연 날이 시간순이고 매매는 없다
  - 새 오류 코드 5개에 모두 한국어 문구가 있다
- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/ui/api.test.ts tests/ui/growth-data.test.ts` · Expected: FAIL
- [ ] **Step 3: 구현한다.** numeric 칸은 기존처럼 `::text`로 읽는다.
- [ ] **Step 4: 통과를 확인한다.** Run: `npm test`와 `npx tsc --noEmit` · Expected: 모두 PASS, 오류 없음
- [ ] **Step 5: Commit** `git commit -m "성장 기록 읽기와 계산"`

---

### Task 4: 성장 화면과 월 결산

**Files:**
- Create: `src/pages/growth/GrowthPage.tsx`, `src/pages/growth/Closing.tsx`, `src/office/GrowthCard.tsx`, `src/office/Building.tsx`, `tests/ui/growth.test.tsx`
- Modify: `src/Shell.tsx`, `src/office/Office.tsx`, `src/pages.css`

**Interfaces:**
- Consumes: Task 3의 `Api`, `data.growth`, `goalProgress`, `RANKS`, `BUILDINGS`
- Produces: 주소 `#growth`(탭에는 없고 오피스 탭이 선택된 것으로 표시), `<GrowthCard data />`, `<Building level={0|1|2|3} />`, `<GrowthPage {...Ctx} now />`, `<Closing {...Ctx} />`

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `처음에는 목표 세 칸이 제안값으로 채워져 있고 저장하면 setBuildingGoals를 부른다`
  - `카드에 건물, 직급, 다음 목표, 넣은 돈과 운용 금액을 나눠 보여준다`: 순자산 34000, 넣은 돈 30000 → "넣은 돈 $30,000", "운용 +$4,000"; 손실이면 "운용 -$4,000"
  - `결산할 달이 있을 때만 "12월 결산하기"가 보인다`
  - `현재가가 오래된 종목이 있으면 자본금 화면으로 보내는 안내가 먼저 나온다`
  - `기록과 잔고가 다르면 다른 항목과 차이를 보여주고 이유 칸을 연다`
  - `복기와 재발 방지책을 건너뛰면 받지 못할 점수를 미리 알려준다`: "복기를 건너뛰면 이번 달은 70점입니다"
  - `결산을 마치면 closeMonth 결과의 점수로 도장 세 개를 보여준다`
  - `화면을 다시 열어도 쓰던 결산 내용이 남아 있다`: unmount 후 render, 결산을 마치면 지워진다
  - `저장에 실패하면 내용이 남고 오류를 보여준다`
  - `매수·매도에 대한 축하 문구가 없다`: 매매만 있는 데이터에서 "축하"가 없다
- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/ui/growth.test.tsx` · Expected: FAIL
- [ ] **Step 3: 구현한다.** 쓰던 내용은 `sessionStorage`의 `office.closing.<월>`에 둔다. 복기와 재발 방지책은 쓸 때마다 바로 서버에 저장한다. 건물 그림은 CSS로 그린 픽셀 그림이다. 도장 애니메이션은 `prefers-reduced-motion: reduce`에서 끈다.
- [ ] **Step 4: 통과를 확인한다.** Run: `npm test`와 `npx tsc --noEmit` · Expected: 모두 PASS
- [ ] **Step 5: Commit** `git commit -m "회사 성장 화면과 월 결산"`

---

### Task 5: 이사회와 새 방의 내용

**Files:**
- Create: `src/pages/growth/Board.tsx`, `src/pages/growth/Rooms.tsx`, `tests/ui/board.test.tsx`
- Modify: `src/pages/growth/GrowthPage.tsx`, `company.config.ts`, `src/pages.css`

**Interfaces:**
- Consumes: Task 3의 `holdBoard`, `openRoom`, `writeLetter`, `saveGarden`, `lessonRanking`, `timeline`
- Produces: `company.config.ts`의 공실 5개에 실제 이름을 넣고 `VACANT_DEPTS`를 `UNLOCKABLE: RoomId[]`로 바꾼다.

| id | 방 | icon |
|---|---|---|
| `brand` | 기록 보관실 | 🗄️ |
| `strategy2` | 교육실 | 📚 |
| `reels` | 역사관 | 🏛️ |
| `carousel` | 서한실 | ✉️ |
| `partner` | 옥상 정원 | 🌿 |

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `이사회 성적표`: 월별 점수, 합계, 최대 하락, 재발 방지책과 교훈이 보이고 운용 성과 옆에 "승진과 관계없음"이 있다
  - `모자라면 부족한 항목만 알려준다`: "2월 복기 30점, 3월 재발 방지책 30점"이 보이고 "강등", "실패"가 없다
  - `승진했으면 아직 열지 않은 방만 고를 수 있다`
  - `방을 고르지 않고 나갔다 와도 고르기 화면이 다시 나온다`: `open_promotion_id`만 있는 데이터로 새로 render
  - `열린 방의 내용만 보인다`: 닫힌 방은 이름과 "승진하면 열립니다"
  - `기록 보관실에서 종목과 낱말로 결산과 복기를 찾는다`
  - `편지는 열리는 날 전에는 본문을 숨기고 날짜만 보여준다`
  - `정원에서 고양이와 장식을 고르면 saveGarden을 부른다`
- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/ui/board.test.tsx` · Expected: FAIL
- [ ] **Step 3: 구현한다.** 사규를 고칠 수 있는 기간이면 이사회 화면에 사규집으로 가는 링크를 둔다. `VACANT_DEPTS`를 쓰던 곳은 Task 6 전까지 `UNLOCKABLE`로만 바꿔 지금 동작을 유지한다.
- [ ] **Step 4: 통과를 확인한다.** Run: `npm test`와 `npx tsc --noEmit` · Expected: 모두 PASS
- [ ] **Step 5: Commit** `git commit -m "이사회와 새 방"`

---

### Task 6: 픽셀 오피스 연결

**Files:**
- Modify: `company.config.ts`, `src/game/{sim,staff,world,OfficeWorld}`, `src/office/{Office,briefing}`, `src/Shell.tsx`, `src/pages.css`, `tests/ui/briefing.test.ts`, `tests/ui/sim.test.ts`

**Interfaces:**
- Consumes: `data.growth.status.rooms`, `building`, `garden`, `UNLOCKABLE`
- Produces:
  - `Company.hire(rooms: string[]): void`: 열린 방의 직원을 한 번만 더한다
  - `Company.celebrate(key: string, text: string): void`: 팀장들이 대표실에 모인다. 같은 key는 한 번만
  - `isOpen(deptId: string, data: CompanyData): boolean`(`briefing.ts`). `answer`, `roomLights`, `deptReport`, 회의 소집이 모두 이것을 쓴다
  - `STAFF_LIST`에 새 방 직원 5명(방마다 팀장 1명)
  - `OfficeWorld`의 새 속성 `building: number`, `garden`, `openRooms: string[]`

- [ ] **Step 1: 실패하는 테스트를 쓴다**
  - `닫힌 방에는 직원이 없고 hire 뒤에는 있다`; 두 번 불러도 한 명
  - `결산할 달이 있으면 비서실 브리핑에 나온다`: "12월 결산을 할 수 있습니다. 1월 31일까지입니다."
  - `쓰지 않은 복기와 재발 방지책 수를 감사실이 말한다`
  - `이사회를 열 수 있거나 방을 고를 수 있으면 비서실이 알린다`
  - `새 방의 보고는 기록에 있는 수만 말한다`: 교육실 "가장 자주 적은 교훈은 …입니다", 기록이 없으면 "아직 복기가 없습니다."
  - `닫힌 방은 회의에 부르지 않고 질문에도 답하지 않는다`
  - `celebrate는 승진과 건물 승급에만 불린다`: 24시간 안에 생긴 승진과 건물이 바뀐 결산에서 한 번씩, 매매 데이터만으로는 0번
- [ ] **Step 2: 실패를 확인한다.** Run: `npx vitest run tests/ui/briefing.test.ts tests/ui/sim.test.ts` · Expected: FAIL
- [ ] **Step 3: 구현한다.** 방 배치와 길찾기 격자는 바꾸지 않는다. 건물 단계는 바닥색과 걷기를 막지 않는 장식으로 표현한다. 고양이와 정원 장식은 옥상 정원 방 안에 그린다.
- [ ] **Step 4: 통과를 확인한다.** Run: `npm test`와 `npx tsc --noEmit` · Expected: 모두 PASS
- [ ] **Step 5: Commit** `git commit -m "성장 결과를 픽셀 오피스에 연결"`

---

### Task 7: 전체 흐름과 문서

**Files:**
- Modify: `tests/e2e/office.mjs`, `README.md`

**Interfaces:**
- Consumes: 앞의 모든 화면

- [ ] **Step 1: `office.mjs` 끝에 성장 흐름을 더한다**

  관리자 연결로 창업일을 지난달로 옮긴다 → 목표 저장 → 현금을 1달러 다르게 적어 차이를 확인하고 고침 → 결산(매도 복기, 결재 없는 매매의 재발 방지책 포함) → 100점 도장 → 첫 승진에서 역사관 열기 → 오피스에 새 직원이 보임 → 새로고침 뒤에도 유지. PC와 휴대폰 크기에서 가로 넘침이 없고, 누르는 곳이 44px 이상이며, 콘솔 오류가 없어야 한다.

- [ ] **Step 2: 실행한다.** Run: `npm run e2e` · Expected: "전체 흐름 확인 통과"
- [ ] **Step 3: `SHOTS=<임시 폴더> npm run e2e`로 PC와 휴대폰 화면을 눈으로 보고 어색한 곳을 고친다**
- [ ] **Step 4: README의 화면 표와 "쓰면서 알아 둘 것"에 결산 기간, 점수, 건물 목표 변경 기간을 더한다**
- [ ] **Step 5: 전체를 확인한다.** Run: `npm test`, `npm run build`, `npm run e2e` · Expected: 모두 통과
- [ ] **Step 6: Commit** `git commit -m "성장 흐름 전체 확인과 안내"` 후 작업 브랜치에 push

## 마무리와 적용 순서

1. 전체 변경을 한 번 검토하고 중요한 문제를 고친다.
2. 실제 기록이 있을 수 있으므로 Supabase `office`의 현재 표와 행 수를 먼저 확인하고, 0006과 0007을 적용한다. 두 파일은 새 표와 함수를 더하기만 한다. 적용 뒤 함수 내용과 권한을 파일과 비교한다.
3. **그다음에** 대표에게 확인받고 기본 브랜치에 합친다. 순서가 바뀌면 배포된 화면이 없는 함수를 불러 열리지 않는다.
