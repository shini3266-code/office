import { useCallback, useEffect, useState } from "react";
import type { Api } from "./data/api";
import { errorMessage } from "./data/errors";
import { useCompany } from "./data/useCompany";
import { Company } from "./game/sim";
import Office from "./office/Office";
import ApprovalRoom from "./pages/approvals/ApprovalRoom";
import { displayState } from "./pages/approvals/state";
import Capital from "./pages/Capital";
import Founding from "./pages/Founding";
import GrowthPage from "./pages/growth/GrowthPage";
import Login from "./pages/Login";
import Rulebook from "./pages/Rulebook";
import Trades from "./pages/Trades";
import { ErrorNote, useNow } from "./ui";

const TABS = [["office", "🏢", "오피스"], ["approvals", "🖋️", "결재실"], ["rules", "📕", "사규집"], ["trades", "📒", "매매 기록"], ["capital", "💰", "자본금"]] as const;
/** 회사 성장은 오피스에서 들어가는 화면이라 탭에 없다. */
type Tab = (typeof TABS)[number][0] | "growth";

/** 휴대폰에서는 결재실부터 연다. */
const home = (): Tab => (window.matchMedia?.("(max-width: 720px)").matches ? "approvals" : "office");
const fromHash = (): Tab => (location.hash === "#growth" ? "growth" : TABS.find(([id]) => `#${id}` === location.hash)?.[0] ?? home());

export default function Shell({ api }: { api: Api }) {
  const [signedIn, setSignedIn] = useState<boolean>();
  const [startError, setStartError] = useState("");
  const [tab, setTab] = useState<Tab>(fromHash);
  const [toastText, setToastText] = useState("");
  const { data, error, refresh } = useCompany(api, signedIn === true);
  const now = useNow();
  // 탭을 오가도 같은 보고를 되풀이하지 않도록 사무실은 여기서 하나만 만든다.
  const [engine] = useState(() => new Company());

  useEffect(() => {
    api.isSignedIn().then(setSignedIn, (e) => setStartError(errorMessage(e)));
    return api.onSignedOut(() => setSignedIn(false));
  }, [api]);
  useEffect(() => {
    const onHash = () => { setTab(fromHash()); window.scrollTo?.(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const toast = useCallback((message: string) => setToastText(message), []);
  useEffect(() => {
    if (!toastText) return;
    const t = setTimeout(() => setToastText(""), 3000);
    return () => clearTimeout(t);
  }, [toastText]);

  if (signedIn === false) return <main className="page-shell"><Login api={api} onDone={() => setSignedIn(true)} /></main>;
  if (data === undefined) {
    return (
      <main className="page-shell"><div className="wrap">
        <ErrorNote text={startError || error} />
        {startError || error
          ? <div className="btn-row">
              <button className="btn" onClick={() => location.reload()}>다시 시도</button>
              <button className="btn btn-ghost" onClick={() => void api.signOut().catch(() => {}).then(() => { setStartError(""); setSignedIn(false); })}>다시 로그인</button>
            </div>
          : <p className="lead" role="status">사무실 불을 켜는 중…</p>}
      </div></main>
    );
  }
  if (data === null || (!data.cashFlows.length && !data.trades.length))
    return <main className="page-shell"><Founding key={String(data === null)} api={api} founded={data !== null} onDone={async () => { location.hash = "#office"; await refresh(); }} /></main>;

  const ctx = { api, data, refresh, toast };
  const ready = data.proposals.filter((p) => displayState(p, now) === "승인 가능").length;
  return (
    <main className="page-shell with-tabs">
      <div className="wrap">
        <header className="top-bar">
          <b className="company-name">{data.company.name}</b>
          <button className="link-btn" onClick={() => void api.signOut().then(() => setSignedIn(false), (e) => toast(errorMessage(e)))}>퇴근</button>
        </header>
        <nav className="tab-bar" aria-label="화면 이동">
          {TABS.map(([id, icon, label]) => (
            <a key={id} href={`#${id}`} aria-current={tab === id || (tab === "growth" && id === "office") ? "page" : undefined}><span aria-hidden="true">{icon}</span>{label}{id === "approvals" && ready ? <i aria-label={`승인 가능 ${ready}건`}>{ready}</i> : null}</a>
          ))}
        </nav>
        <ErrorNote text={error} />
        {tab === "office" ? <Office engine={engine} data={data} now={now} /> : null}
        {tab === "growth" ? <GrowthPage {...ctx} now={now} /> : null}
        {tab === "approvals" ? <ApprovalRoom {...ctx} now={now} /> : null}
        {tab === "rules" ? <Rulebook {...ctx} now={now} /> : null}
        {tab === "trades" ? <Trades {...ctx} now={now} /> : null}
        {tab === "capital" ? <Capital {...ctx} now={now} /> : null}
        <footer>
          픽셀 오피스 원본: 갓생맘 🎀 <a href="https://www.instagram.com/godseng.mom/" target="_blank" rel="noreferrer">@godseng.mom</a>
          <br />© godseng.mom · 자유롭게 쓰되 무단 재판매 금지
        </footer>
      </div>
      <div className={`toast ${toastText ? "show" : ""}`} role="status">{toastText}</div>
    </main>
  );
}
