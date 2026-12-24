// 실제 브라우저로 창업부터 매매 기록까지 확인한다. 실행: npm run e2e (npm test와 동시에 돌리지 않는다)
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
  const checkTabs = async (page, kind) => {
    for (const tab of TABS) {
      await page.locator(`.tab-bar a[href="#${tab}"]`).click();
      await page.locator(`.tab-bar a[href="#${tab}"][aria-current="page"]`).waitFor();
      await page.waitForTimeout(tab === "office" ? 1500 : 150);
      const layout = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll("button, a, select, textarea, summary, input:not([type=checkbox])")]
          .filter((e) => !e.closest("footer") && e.getClientRects().length && e.getBoundingClientRect().height < 43.5)
          .map((e) => `${e.textContent || e.tagName} ${Math.round(e.getBoundingClientRect().height)}px`),
      }));
      assert.ok(layout.over <= 0, `${kind} ${tab}: 가로로 ${layout.over}px 넘침`);
      if (kind === "phone") assert.deepEqual(layout.small, [], `${tab}: 누르기에 작은 칸`);
      await shot(page, `${kind}-${tab}`);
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
  await click(pc, "매수 결재서 쓰기");
  const memo = {
    "티커": "aapl", "회사 이름": "애플", "금액 (달러)": "500", "최고 매수 단가 (달러)": "120",
    "사는 이유 1": "기기와 서비스를 함께 팔아 고객이 잘 떠나지 않는다.", "사는 이유 2": "현금을 꾸준히 번다.", "사는 이유 3": "가격이 내가 계산한 가치보다 싸다.",
    "왜 지금인가요?": "실적을 확인했다.", "왜 이 가격인가요?": "이익 대비 부담이 적다.", "왜 이 비중인가요?": "틀려도 회사가 버틴다.",
    "틀렸다고 인정할 조건 1": "서비스 매출이 두 분기 연속 줄어든다.", "최악의 경우 손실액 (달러)": "250", "회사가 받을 타격": "자본금의 2.5%",
  };
  for (let i = 1; i <= 3; i++) Object.assign(memo, { [`망할 이유 ${i}`]: `위험 ${i}`, [`${i}번에 대한 답변`]: `대응 ${i}` });
  for (const [label, value] of Object.entries(memo)) await fill(pc, label, value);
  await pc.getByLabel("빌린 돈이 아닙니다").check();
  await pc.getByLabel(/무엇으로 돈을 버는지/).check();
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
