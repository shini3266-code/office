import { useState } from "react";
import { backupFile, download } from "../data/backup";
import { clean, drawdown, krw, num, usd } from "../data/format";
import { newYorkDate, seoulDate, seoulDay } from "../data/time";
import type { CashFlow, CashFlowInput, Position } from "../data/types";
import type { Ctx } from "../data/useCompany";
import { ErrorNote, Field, Notice, NumberField, Select, TextArea, useAction, useRequestId, Win } from "../ui";
import CancelRecord from "./CancelRecord";

type PageProps = Ctx & { now: Date };
const FLOW = { deposit: "입금", withdrawal: "출금", dividend: "배당" } as const;

function Summary({ data }: PageProps) {
  const s = data.status;
  const items = [
    ["순자산", usd(s.equity)], ["쓸 수 있는 현금", usd(s.available_cash)], ["현금", usd(s.cash)], ["최고점 대비", drawdown(s.drawdown_pct)],
  ];
  return (
    <Win title="💰 자본금 현황">
      <dl className="stat-grid">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {s.equity_krw ? <p className="note">참고: 약 {krw(s.equity_krw)} ({s.fx_date} 환율 {num(s.fx_rate!)}원)</p> : null}
    </Win>
  );
}

function Review({ api, refresh, toast, data }: PageProps) {
  const [body, setBody] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Win title="🚨 원인 점검">
      <p className="note warn">최고점에서 {data.status.drawdown_pct}% 줄어 신규 매수를 멈췄습니다. 원인을 점검하면 다시 살 수 있습니다.</p>
      <TextArea label="무엇이 문제였나요?" hint="원칙을 어긴 탓인지, 원칙대로 했는데 시장이 내린 것인지 구분해 적어 주세요" rows={5} value={body} onValue={setBody} />
      <ErrorNote text={error} />
      <button className="btn btn-primary" disabled={busy || !body.trim()}
        onClick={() => void run(async () => { await api.fileDrawdownReview(body.trim()); toast("점검서를 보관했습니다"); await refresh(); })}>점검서 제출</button>
    </Win>
  );
}

function HoldingMemoForm({ ticker, api, refresh, toast }: PageProps & { ticker: string }) {
  const [reasons, setReasons] = useState(["", "", ""]);
  const [exit, setExit] = useState("");
  const { busy, error, run } = useAction();
  return (
    <details>
      <summary>{ticker} 보유 메모 쓰기</summary>
      <p className="note">보유 이유와 매도 조건을 적어야 더 살 수 있습니다.</p>
      {reasons.map((r, i) => <TextArea key={i} label={`보유 이유 ${i + 1}`} value={r} onValue={(v) => setReasons(reasons.map((x, j) => (j === i ? v : x)))} />)}
      <TextArea label="매도 조건" value={exit} onValue={setExit} />
      <ErrorNote text={error} />
      <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => {
        await api.saveHoldingMemo(ticker, { reasons, exit_conditions: [{ id: "c1", text: exit }] });
        toast("보유 메모를 저장했습니다");
        await refresh();
      })}>보유 메모 저장</button>
    </details>
  );
}

const jumped = (p: Position, next: string) => Math.abs(Number(next) / Number(p.price) - 1) > 0.5;

function Holdings(props: PageProps) {
  const { api, data, refresh, toast, now } = props;
  const { positions, exit_conditions } = data.status;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [date, setDate] = useState(newYorkDate(now));
  const [doubt, setDoubt] = useState("");
  const { busy, error, run } = useAction();
  const request = useRequestId();

  const save = (sure: boolean) => {
    // 고친 값만 보낸다. 손대지 않은 값까지 보내면 오래된 가격이 오늘 가격으로 바뀐다.
    const edited = positions.filter((p) => draft[p.ticker] !== undefined);
    const prices = edited.map((p) => ({ ticker: p.ticker, price: clean(draft[p.ticker]) }));
    const odd = edited.filter((p, i) => jumped(p, prices[i].price));
    if (odd.length && !sure) {
      setDoubt(`${odd.map((p) => p.ticker).join(", ")} 현재가가 50% 넘게 바뀌었습니다. 정말 맞나요? 분할이라면 매매 기록 화면에서 분할로 적어 주세요.`);
      return;
    }
    setDoubt("");
    void run(async () => {
      if (!prices.length) throw new Notice("새 현재가를 입력해 주세요. 값이 그대로라면 같은 값을 다시 입력하면 됩니다.");
      await api.recordPrices(prices, date, request.idFor([prices, date]));
      request.done();
      setDraft({});
      toast("현재가를 저장했습니다");
      await refresh();
    });
  };

  return (
    <Win title="📦 보유 종목">
      {positions.length ? (
        <form onSubmit={(e) => { e.preventDefault(); save(false); }}>
          <ul className="records">
            {positions.map((p) => (
              <li key={p.ticker}>
                <div className="record-head"><b>{p.ticker}</b><span>{num(p.quantity)}주 · {usd(p.value)}</span><small>비중 {p.weight_pct}%</small></div>
                <p className="note">
                  평균 단가 {usd(p.avg_cost)} · {p.price_date} 현재가{p.price_stale ? " (오래됨, 갱신 필요)" : ""}
                  {p.over_limit ? <><br />🔔 주가 상승으로 한도 초과. 팔 필요는 없지만 더 살 수는 없습니다.</> : null}
                </p>
                <NumberField label={`${p.ticker} 현재가 (달러)`} value={draft[p.ticker] ?? p.price} onValue={(v) => { setDraft({ ...draft, [p.ticker]: v }); setDoubt(""); }} />
                {exit_conditions[p.ticker]?.length ? null : <HoldingMemoForm {...props} ticker={p.ticker} />}
              </li>
            ))}
          </ul>
          <Field label="현재가 날짜 (뉴욕)" type="date" required max={newYorkDate(now)} value={date} onValue={setDate} />
          <ErrorNote text={error || doubt} />
          <div className="btn-row">
            {doubt
              ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(true)}>맞습니다, 저장</button>
              : <button className="btn btn-primary" disabled={busy}>현재가 저장</button>}
          </div>
        </form>
      ) : <p className="lead">보유한 종목이 없습니다.</p>}
      {positions.length ? (
        <CancelRecord label="방금 저장한 현재가 취소" confirm="현재가 취소"
          onCancel={async (reason) => { await api.voidLastPrices(reason); toast("현재가 입력을 취소했습니다"); await refresh(); }} />
      ) : null}
    </Win>
  );
}

function FlowForm({ api, refresh, toast, now }: PageProps) {
  const empty = { usd: "", krw: "", fee: "" };
  const [kind, setKind] = useState<CashFlow["kind"]>("deposit");
  const [date, setDate] = useState(seoulDate(now));
  const [f, setF] = useState(empty);
  const { busy, error, run } = useAction();
  const request = useRequestId();
  const exchange = kind !== "dividend";
  return (
    <Win title="🏦 자금 이동">
      <form onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const flow: CashFlowInput = { kind, usd_amount: clean(f.usd), occurred_on: date };
          if (exchange && clean(f.krw)) {
            flow.krw_amount = clean(f.krw);
            const rate = Number(flow.krw_amount) / Number(flow.usd_amount);
            if (Number.isFinite(rate)) flow.fx_rate = String(Number(rate.toFixed(4)));
          }
          if (exchange && clean(f.fee)) flow.fee_usd = clean(f.fee);
          await api.recordCashFlow(flow, request.idFor(flow));
          request.done();
          setF(empty);
          toast(`${FLOW[kind]}을 기록했습니다`);
          await refresh();
        });
      }}>
        <div className="field-grid">
          <Select label="종류" value={kind} onValue={(v) => setKind(v as CashFlow["kind"])}>
            {Object.entries(FLOW).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <NumberField label="금액 (달러)" hint={kind === "dividend" ? "세금을 뗀 뒤 받은 금액" : undefined} value={f.usd} onValue={(v) => setF({ ...f, usd: v })} />
          {exchange ? <NumberField label="원화 금액 (선택)" hint="환전했다면 적어 주세요" value={f.krw} onValue={(v) => setF({ ...f, krw: v })} /> : null}
          {exchange ? <NumberField label="환전 수수료 (달러, 선택)" hint="기록용입니다. 금액에는 수수료를 뺀 뒤 실제로 받은 달러를 적어 주세요" value={f.fee} onValue={(v) => setF({ ...f, fee: v })} /> : null}
          <Field label="날짜" type="date" required max={seoulDate(now)} value={date} onValue={setDate} />
        </div>
        <ErrorNote text={error} />
        <button className="btn btn-primary" disabled={busy}>자금 저장</button>
      </form>
    </Win>
  );
}

function FxAndBackup({ api, data, refresh, toast, now }: PageProps) {
  const [rate, setRate] = useState("");
  const fx = useAction();
  const backup = useAction();
  return (
    <Win title="💱 환율과 백업">
      <NumberField label="오늘 환율 (1달러 = 원)" hint={data.status.fx_date ? `최근 입력 ${data.status.fx_date}` : "원화 평가액을 참고로 보여줄 때만 씁니다"} value={rate} onValue={setRate} />
      <ErrorNote text={fx.error || backup.error} />
      <div className="btn-row">
        <button className="btn" disabled={fx.busy || !rate.trim()} onClick={() => void fx.run(async () => {
          await api.recordFxRate(clean(rate), seoulDate(now));
          setRate("");
          toast("환율을 저장했습니다");
          await refresh();
        })}>환율 저장</button>
        <button className="btn btn-mint" disabled={backup.busy} onClick={() => void backup.run(async () => {
          download(backupFile(await api.exportAll()));
          toast("백업 파일을 만들었습니다");
        })}>전체 기록 백업 받기</button>
      </div>
      <p className="note">한 달에 한 번은 백업을 받아 두세요.</p>
    </Win>
  );
}

export default function Capital(props: PageProps) {
  const { api, data, refresh, toast } = props;
  return (
    <div className="page-grid">
      <div className="stack">
        <Summary {...props} />
        {data.status.buy_blocked ? <Review {...props} /> : null}
        <Holdings {...props} />
      </div>
      <div className="stack">
        <FlowForm {...props} />
        <FxAndBackup {...props} />
        <Win title="🧾 자금 내역">
          {data.cashFlows.length ? (
            <ul className="records" aria-label="자금 내역">
              {data.cashFlows.map((c) => (
                <li key={c.id} className={c.canceled_at ? "canceled" : ""}>
                  <div className="record-head"><b>{FLOW[c.kind]}</b><span>{usd(c.usd_amount)}{c.krw_amount ? ` (${krw(c.krw_amount)})` : ""}</span><small>{c.occurred_on}</small></div>
                  {c.canceled_at ? <p className="note">취소함: {c.cancel_reason}</p>
                    : <CancelRecord onCancel={async (reason) => { await api.cancelCashFlow(c.id, reason); toast("기록을 취소했습니다"); await refresh(); }} />}
                </li>
              ))}
            </ul>
          ) : <p className="lead">아직 자금 내역이 없습니다.</p>}
          {data.reviews.length ? (
            <details><summary>지난 원인 점검서 {data.reviews.length}건</summary>
              <ul className="history">{data.reviews.map((r) => <li key={r.id}><b>{seoulDay(r.created_at)}</b><br />{r.body}</li>)}</ul>
            </details>
          ) : null}
        </Win>
      </div>
    </div>
  );
}
