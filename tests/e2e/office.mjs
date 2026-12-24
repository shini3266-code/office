// 실제 브라우저로 창업부터 매매 기록, 월 결산과 승진까지 확인한다. 실행: npm run e2e (npm test와 동시에 돌리지 않는다)
// SHOTS=폴더 를 주면 화면 사진을 남긴다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT, startEmulator } from "./emulator.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const TABS = ["office", "approvals", "rules", "trades", "capital"];
const emulator = await startEmulator();
let browser;

try {
  const dist = mkdtempSync(join(tmpdir(), "office-e2e-"));
  execFileSync("npx", ["vite", "build", "--logLevel", "error", "--outDir", dist], {
    stdio: "inherit", env: { ...process.env, VITE_SUPABASE_URL: emulator.url, VITE_SUPABASE_PUBLISHABLE_KEY: "public-test-key" },
  });
  emulator.serve(dist);
  browser = await chromium.launch();

  const problems = [];
  const open = async (options) => {
    const page = await (await browser.newContext({ locale: "ko-KR", ...options })).newPage();
    page.setDefaultTimeout(5_000);
    // 창이 떠오르고 버튼이 움직이는 효과를 기다리지 않는다
    await page.addInitScript(() => addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "* { transition: none !important } .win { animation: none !important }" }))));
    // 웹 글꼴은 인터넷이 막힌 곳에서도 확인할 수 있게 받지 않는다
    await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
    page.on("pageerror", (e) => problems.push(String(e)));
    // 400은 일부러 낸 오류(틀린 비밀번호, 사유 빠진 사고 기록)다
    page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !m.text().includes("status of 400")) problems.push(m.text()); });
    return page;
  };
  const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`), fullPage: true }); };
  const fill = (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);
  const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
  const see = (page, text) => page.getByText(text).first().waitFor();
  const login = async (page) => {
    await page.goto(emulator.url);
    await fill(page, "이메일", ACCOUNT.email);
    await fill(page, "비밀번호", ACCOUNT.password);
    await click(page, "출근하기");
  };
  const checkLayout = async (page, kind, tab) => {
    const layout = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll("button, a, select, textarea, summary, input:not([type=checkbox])")]
        .filter((e) => !e.closest("footer") && e.getClientRects().length && e.getBoundingClientRect().height < 43.5)
        .map((e) => `${e.textContent || e.tagName} ${Math.round(e.getBoundingClientRect().height)}px`),
    }));
    assert.ok(layout.over <= 0, `${kind} ${tab}: 가로로 ${layout.over}px 넘침`);
    if (kind === "phone") assert.deepEqual(layout.small, [], `${tab}: 누르기에 작은 칸`);
    await shot(page, `${kind}-${tab}`);
  };
  const checkTabs = async (page, kind) => {
    for (const tab of TABS) {
      await page.locator(`.tab-bar a[href="#${tab}"]`).click();
      await page.locator(`.tab-bar a[href="#${tab}"][aria-current="page"]`).waitFor();
      await page.waitForTimeout(tab === "office" ? 1500 : 150);
      await checkLayout(page, kind, tab);
    }
  };

  // ── PC: 로그인, 창업, 매수 결재서 제출 ──
  const pc = await open({ viewport: { width: 1440, height: 900 } });
  await pc.goto(emulator.url);
  await shot(pc, "pc-login");
  await fill(pc, "이메일", ACCOUNT.email);
  await fill(pc, "비밀번호", "wrong");
  await click(pc, "출근하기");
  await see(pc, "이메일이나 비밀번호가 맞지 않습니다.");
  await fill(pc, "비밀번호", ACCOUNT.password);
  await click(pc, "출근하기");
  await fill(pc, "회사 이름", "차분한 투자회사");
  await fill(pc, "시작 현금 (달러)", "10,000");
  await click(pc, "보유 종목 추가");
  for (const [label, value] of [["티커", "msft"], ["수량", "2"], ["평균 단가 (달러)", "300"], ["현재가 (달러)", "400"]]) await fill(pc, label, value);
  await shot(pc, "pc-founding");
  await click(pc, "창업하기");
  await see(pc, "$10,800.00");
  await fill(pc, "대표 지시 입력", "MSFT 비중");
  await click(pc, "묻기");
  await see(pc, /MSFT 비중은 7\.4\d%입니다/);

  await pc.locator('.tab-bar a[href="#approvals"]').click();
  const memo = {
    "티커": "aapl", "회사 이름": "애플", "금액 (달러)": "500", "최고 매수 단가 (달러)": "120",
    "사는 이유 1": "기기와 서비스를 함께 팔아 고객이 잘 떠나지 않는다.", "사는 이유 2": "현금을 꾸준히 번다.", "사는 이유 3": "가격이 내가 계산한 가치보다 싸다.",
    "왜 지금인가요?": "실적을 확인했다.", "왜 이 가격인가요?": "이익 대비 부담이 적다.", "왜 이 비중인가요?": "틀려도 회사가 버틴다.",
    "틀렸다고 인정할 조건 1": "서비스 매출이 두 분기 연속 줄어든다.", "최악의 경우 손실액 (달러)": "250", "회사가 받을 타격": "자본금의 2.5%",
  };
  for (let i = 1; i <= 3; i++) Object.assign(memo, { [`망할 이유 ${i}`]: `위험 ${i}`, [`${i}번에 대한 답변`]: `대응 ${i}` });
  const writeMemo = async (page, over = {}) => {
    await click(page, "매수 결재서 쓰기");
    for (const [label, value] of Object.entries({ ...memo, ...over })) await fill(page, label, value);
    await page.getByLabel("빌린 돈이 아닙니다").check();
    await page.getByLabel(/무엇으로 돈을 버는지/).check();
  };
  await writeMemo(pc);
  await shot(pc, "pc-proposal");
  await pc.getByRole("button", { name: /제출/ }).click();
  await see(pc, "숙성 중");
  await checkTabs(pc, "pc");

  // ── 하루 뒤, 휴대폰: 승인하고 매매 기록 ──
  await emulator.admin.query("update public.proposals set submitted_at = submitted_at - interval '25 hours', ready_at = ready_at - interval '25 hours' where status = 'submitted'");
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await login(phone);
  await see(phone, "결재함"); // 휴대폰 첫 화면은 결재실
  await phone.getByRole("button", { name: /승인 가능 AAPL/ }).click();
  await phone.getByLabel(/결재해 줄까/).fill("이 근거라면 결재한다.");
  await shot(phone, "phone-approve");
  await click(phone, "승인");
  await see(phone, "승인됨");

  await phone.locator('.tab-bar a[href="#trades"]').click();
  await phone.getByLabel("연결할 결재서").selectOption({ index: 1 });
  await fill(phone, "수량", "4");
  await fill(phone, "체결 단가 (달러)", "120");
  await click(phone, "매매 저장");
  await see(phone, "매매를 기록했습니다");

  await phone.getByLabel("연결할 결재서").selectOption("none"); // 결재 없는 매매도 숨기지 않고 받는다
  await fill(phone, "티커", "NVDA");
  await fill(phone, "수량", "1");
  await fill(phone, "체결 단가 (달러)", "100");
  await fill(phone, "사유 한 줄", "뉴스를 보고 급하게 샀다.");
  await click(phone, "매매 저장");
  await see(phone, "기록해 주셔서 다행입니다");
  await phone.locator('.tab-bar a[href="#capital"]').click();
  await see(phone, "$10,800.00"); // 산 만큼 현금이 줄고 주식이 늘어 순자산은 그대로다
  await see(phone, "$9,420.00");

  const download = phone.waitForEvent("download");
  await click(phone, "전체 기록 백업 받기");
  const file = await download;
  assert.match(file.suggestedFilename(), /^office-backup-\d{4}-\d\d-\d\d\.json$/);
  const backup = JSON.parse(readFileSync(await file.path(), "utf8"));
  assert.deepEqual(backup.tables.trades.map((t) => [t.ticker, t.quantity, t.accident_codes]), [["MSFT", "2", []], ["AAPL", "4", []], ["NVDA", "1", ["no_approval"]]]);

  await checkTabs(phone, "phone");

  // ── 한 달 뒤, 휴대폰: 목표, 월 결산, 첫 승진, 새 방 ──
  await phone.locator('.tab-bar a[href="#trades"]').click();
  await phone.getByLabel("연결할 결재서").selectOption("none");
  await phone.getByLabel("매매 종류").selectOption("sell");
  await fill(phone, "티커", "MSFT");
  await fill(phone, "수량", "1");
  await fill(phone, "체결 단가 (달러)", "400");
  await fill(phone, "사유 한 줄", "불안해서 팔았다.");
  await click(phone, "매매 저장");
  await see(phone, "기록해 주셔서 다행입니다");
  await emulator.admin.query("update public.companies set founded_at = founded_at - interval '1 month'");
  await phone.reload();
  await phone.locator('.tab-bar a[href="#office"]').click();
  await phone.getByRole("link", { name: /월 결산하기/ }).click();
  await fill(phone, "사무실 목표 (달러)", "10,900");
  await click(phone, "목표 저장");
  await see(phone, "건물 목표를 저장했습니다");
  await phone.locator('.tab-bar a[href="#capital"]').click();
  await fill(phone, "MSFT 현재가 (달러)", "590"); // 순자산이 목표를 넘는다. 건물은 결산 때만 커진다
  await click(phone, "현재가 저장");
  await see(phone, "$10,990.00");
  await phone.locator('.tab-bar a[href="#office"]').click();
  await see(phone, "목표에 닿았습니다. 월 결산을 마칠 때 확정됩니다.");
  await phone.getByRole("link", { name: /월 결산하기/ }).click();
  await fill(phone, "증권사 현금 (달러)", "9,821");
  for (const [ticker, quantity] of [["MSFT", "1"], ["AAPL", "4"], ["NVDA", "1"]]) await fill(phone, `${ticker} 수량`, quantity);
  await see(phone, /현금: 앱 \$9,820\.00, 증권사 \$9,821/);
  await see(phone, "지금 마치면 40점입니다.");
  await checkLayout(phone, "phone", "closing");
  await fill(phone, "증권사 현금 (달러)", "9,820");
  await fill(phone, "한 달을 한 줄로 적으면", "급하게 움직인 날이 두 번 있었다.");
  await phone.reload(); // 쓰던 결산은 새로고침해도 남는다
  assert.equal(await phone.getByLabel("한 달을 한 줄로 적으면").inputValue(), "급하게 움직인 날이 두 번 있었다.");
  assert.equal(await phone.getByLabel("다른 이유").count(), 0);
  await phone.getByLabel("산 근거가 맞았나요?").selectOption("partly");
  await phone.getByLabel("매도 조건을 지켰나요?").selectOption("no");
  await phone.getByLabel("가장 큰 교훈").selectOption("reacted_to_news");
  await fill(phone, "다음에 바꿀 점", "팔기 전에 매도 조건을 다시 읽는다.");
  await click(phone, "MSFT 복기 저장");
  for (const ticker of ["NVDA", "MSFT"]) {
    await fill(phone, `${ticker} 재발 방지책`, "결재서부터 쓴다.");
    await click(phone, `${ticker} 재발 방지책 저장`);
  }
  await see(phone, "지금 마치면 100점입니다.");
  await phone.getByRole("button", { name: /월 결산 마치기/ }).click();
  await see(phone, /월은 100점입니다/);
  await see(phone, "건물이 사무실로 커졌습니다");
  await phone.waitForTimeout(1_200);
  await checkLayout(phone, "phone", "closed");
  await phone.getByRole("button", { name: /역사관/ }).click();
  await see(phone, "차분한 투자회사 창업");
  await checkLayout(phone, "phone", "growth");
  await phone.reload();
  await see(phone, "차분한 투자회사 창업"); // 새로고침해도 방과 건물이 남아 있다
  await see(phone, "사무실로 이사");

  await pc.goto(`${emulator.url}/#office`);
  await pc.reload();
  await pc.getByText("임다온").first().waitFor({ state: "attached" }); // 역사관에 직원이 들어왔다
  await see(pc, /회사가 사무실로 이사했습니다/);
  await pc.waitForTimeout(3_500);
  await checkLayout(pc, "pc", "office-grown");
  await pc.goto(`${emulator.url}/#growth`);
  await see(pc, "차분한 투자회사 창업");
  await checkLayout(pc, "pc", "growth");

  // 방을 모두 열고 정원을 꾸민 모습
  await emulator.admin.query("insert into public.promotions (user_id, source, source_key, room_id, opened_at) select user_id, 'board', 'e2e-' || r, r, now() from public.companies, unnest(array['brand', 'strategy2', 'carousel', 'partner']) r");
  await pc.reload();
  await pc.getByLabel("고양이").selectOption("cheese");
  for (const name of ["나무", "벤치", "전구", "연못"]) await pc.getByLabel(name, { exact: true }).check();
  await click(pc, "정원 저장");
  await see(pc, "정원을 꾸몄습니다");
  await checkLayout(pc, "pc", "rooms");
  await pc.goto(`${emulator.url}/#office`);
  await pc.getByRole("img", { name: "고양이" }).waitFor();
  await pc.waitForTimeout(2_000);
  await checkLayout(pc, "pc", "office-full");
  await phone.reload();
  await see(phone, "정원 저장");
  await checkLayout(phone, "phone", "rooms");

  // ── AI 직원: 출입증, 반론, 고쳐 쓰기, 지난 반론 ──
  await phone.locator('.tab-bar a[href="#rules"]').click();
  await click(phone, "출입증 만들기");
  const pass = await phone.getByLabel("새 출입증").inputValue();
  assert.match(pass, /^[0-9a-f]{64}$/);
  await phone.getByLabel("새 출입증").evaluate((e) => { e.value = "사진에는 남기지 않음"; });
  await checkLayout(phone, "phone", "staff-desk");
  const desk = async (name, body = {}) => {
    const res = await fetch(`${emulator.url}/rest/v1/rpc/${name}`, {
      method: "POST", headers: { apikey: "public-test-key", "content-type": "application/json", "x-reviewer-token": pass }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  await pc.goto(`${emulator.url}/#approvals`);
  await pc.reload();
  await writeMemo(pc, { "티커": "amzn", "회사 이름": "아마존", "금액 (달러)": "200" });
  await pc.getByRole("button", { name: /제출/ }).click();
  await pc.getByRole("button", { name: /AMZN/ }).click();
  await see(pc, "반대 심사역이 매일 저녁 8시 38분쯤 읽습니다.");
  const inbox = await desk("reviewer_inbox");
  assert.deepEqual(inbox.body.proposals.map((p) => p.ticker), ["AMZN"]);
  const points = [
    { field: "reasons", claim: "이유 1과 2는 지금 잘한다는 말일 뿐이다", detail: "앞으로도 이긴다는 근거가 없다. 경쟁사가 값을 내렸을 때 고객이 남는지 적지 않았다.", sources: [] },
    { field: "bear_cases", claim: "클라우드 투자 부담이 빠졌다", detail: "설비 투자가 현금을 얼마나 줄이는지 따지지 않았다. 공시에는 투자가 늘고 있다고 적혀 있다.",
      sources: [{ title: "Form 10-K, 연간 보고서", url: "https://www.sec.gov/example", opened: true }, { title: "투자 확대를 다룬 기사", url: "https://news.example.com/a", opened: false }] },
    { field: "exit_conditions", claim: "매도 조건의 기간이 늦다", detail: "두 분기를 기다리면 최악의 손실로 적은 금액을 넘을 수 있다.", sources: [] },
  ];
  const [read] = inbox.body.proposals;
  assert.equal((await desk("reviewer_file", { p_proposal: read.id, p_submitted_at: read.submitted_at, p_points: points })).status, 200);
  await pc.reload();
  await pc.getByRole("button", { name: /AMZN/ }).click();
  await see(pc, points[1].claim);
  assert.equal(await pc.locator(".ai-points > li").count(), 3);
  await checkLayout(pc, "pc", "review");
  await phone.locator('.tab-bar a[href="#approvals"]').click();
  await phone.reload();
  await phone.getByRole("button", { name: /AMZN/ }).click();
  await see(phone, points[1].claim);
  await checkLayout(phone, "phone", "review");
  await phone.getByRole("button", { name: /고쳐/ }).click();
  await phone.getByRole("button", { name: /^제출하고/ }).waitFor(); // 고치는 동안에도 반론이 보인다
  await see(phone, points[1].claim);
  await checkLayout(phone, "phone", "review-editing");
  await fill(phone, "왜 지금인가요?", "설비 투자 계획까지 확인했다.");
  await phone.getByRole("button", { name: /^제출하고/ }).click();
  await phone.getByRole("button", { name: /AMZN/ }).click();
  await phone.getByText("지난 반론 1건").click();
  await see(phone, points[1].claim);
  await checkLayout(phone, "phone", "review-past");

  // ── 애널리스트: 조사 맡기기, 자료, 결재서로 이어 쓰기 ──
  await pc.goto(`${emulator.url}/#approvals`);
  await pc.reload();
  await fill(pc, "티커", "cost");
  await fill(pc, "회사 이름", "코스트코");
  await fill(pc, "궁금한 점 (선택)", "회원비를 올려도 회원이 안 떠나나?");
  await click(pc, "조사 맡기기");
  await pc.getByText(/(오늘|내일) 저녁에 조사합니다/).waitFor();
  await checkLayout(pc, "pc", "research-desk");
  await phone.locator('.tab-bar a[href="#approvals"]').click();
  await phone.reload();
  await phone.getByText(/(오늘|내일) 저녁에 조사합니다/).waitFor();
  await checkLayout(phone, "phone", "research-desk");
  const { body: { requests } } = await desk("analyst_inbox");
  assert.deepEqual(requests.map((r) => [r.ticker, r.question]), [["COST", "회원비를 올려도 회원이 안 떠나나?"]]);
  const filing = (name) => [{ title: `${name}, 회사 공시`, url: `https://data.sec.gov/api/xbrl/companyconcept/CIK0000909832/us-gaap/${name}.json`, opened: true }];
  const news = [{ title: "회원비 인상을 다룬 기사, 2026년 9월", url: "https://news.example.com/a", opened: false }];
  const report = {
    business: [{ text: "회원비를 받고 창고형 매장에서 물건을 싸게 판다. 이익의 큰 몫이 회원비에서 나온다.", sources: news }],
    numbers: [["매출", "2025 회계연도 (2025-08-31까지)", "2,752억 달러", "Revenues"], ["매출", "2026 회계연도 (2026-08-30까지)", "2,900억 달러", "Revenues"],
      ["순이익", "2026 회계연도 (2026-08-30까지)", "85억 달러", "NetIncomeLoss"]].map(([label, period, value, name]) => ({ label, period, value, sources: filing(name) })),
    events: [{ date: "2026-12-10", text: "분기 실적을 발표했다.", sources: news }],
    risks: [{ text: "회원이 줄면 이익이 준다고 밝혔다.", sources: news }],
    answer: [{ text: "지난번 인상 뒤 갱신율은 거의 그대로였다.", sources: news }],
    missing: ["나라별 회원 갱신율"],
  };
  assert.equal((await desk("analyst_file", { p_request: requests[0].id, p_report: report })).status, 200);
  for (const [page, kind] of [[pc, "pc"], [phone, "phone"]]) {
    await page.reload();
    await page.getByRole("button", { name: /자료 도착.*COST/ }).click();
    await see(page, "나라별 회원 갱신율");
    await checkLayout(page, kind, "research-report");
  }
  await click(phone, "이 종목으로 결재서 쓰기");
  assert.equal(await phone.getByLabel("티커", { exact: true }).inputValue(), "COST");
  assert.equal(await phone.getByLabel("사는 이유 1", { exact: true }).inputValue(), "");
  assert.equal(await phone.evaluate(() => scrollY), 0);
  await phone.getByText("김서연의 조사 자료").click();
  await see(phone, "나라별 회원 갱신율");
  await checkLayout(phone, "phone", "research-in-memo");

  await phone.locator('.tab-bar a[href="#rules"]').click();
  for (const name of ["윤규아 반대 심사역", "김서연 애널리스트"]) await phone.getByRole("group", { name }).getByText("1 / 10건").waitFor();
  assert.equal(await phone.getByLabel("새 출입증").count(), 0);
  await click(phone, "출입증 없애기");
  await click(phone, "정말 없애기");
  await see(phone, "출근 전");
  const blocked = await desk("reviewer_inbox");
  assert.deepEqual([blocked.status, blocked.body.message], [400, "invalid_pass"]);

  await phone.locator('.tab-bar a[href="#capital"]').click();
  await phone.reload();
  await see(phone, "자본금 현황"); // 다시 열어도 로그인과 기록이 남아 있다
  await click(phone, "퇴근");
  await see(phone, "대표 전용 출입구");

  assert.deepEqual(problems, [], "브라우저 오류");
  console.log("전체 흐름 확인 통과");
} finally {
  await browser?.close();
  await emulator.stop();
}
