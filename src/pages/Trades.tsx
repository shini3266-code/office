import { useState } from "react";
import { accidentText } from "../data/accidents";
import { errorCode, errorDetail } from "../data/errors";
import { clean, num, usd } from "../data/format";
import { newYorkDate } from "../data/time";
import type { AccidentCode, HoldingInput, Side, Trade, TradeInput } from "../data/types";
import type { Ctx } from "../data/useCompany";
import { ErrorNote, Field, NumberField, Select, TextArea, useAction, useRequestId, Win } from "../ui";
import { displayState } from "./approvals/state";
import CancelRecord from "./CancelRecord";
import HoldingRows, { cleanHoldings } from "./HoldingRows";

type PageProps = Ctx & { now: Date };
const NONE = "none";
const FOUND = "연결이 끊겼지만 이미 저장돼 있습니다";
const GRACE = 7 * 86_400_000; // 창업하고 이만큼 지난 뒤 등록한 보유 종목은 표시한다
const KIND = { buy: "매수", sell: "매도", inherited: "승계", split: "분할" } as const;

function TradeForm({ api, data, refresh, toast, now }: PageProps) {
  const empty = { ticker: "", trade_date: newYorkDate(now), quantity: "", price: "", fee: "", tax: "", fx_rate: data.status.fx_rate ?? "", note: "" };
  const [link, setLink] = useState("");
  const [kind, setKind] = useState<Side>("buy");
  const [f, setF] = useState(empty);
  const [codes, setCodes] = useState<AccidentCode[]>([]);
  const { busy, error, run, clear } = useAction();
  const reset = () => { setF({ ...empty, fx_rate: f.fx_rate, trade_date: f.trade_date }); setLink(""); setCodes([]); };
  const request = useRequestId({ name: "trade", saved: data.trades, onFound: () => { reset(); clear(); toast(FOUND); } });
  const options = data.proposals.filter((p) => p.status === "approved");
  const p = options.find((x) => x.id === link);
  const side = p?.side ?? kind;
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const asksNote = link === NONE || codes.length > 0;

  const save = async () => {
    if (await run(send)) return;
    request.failed();
    await refresh(); // 응답만 못 받고 저장됐을 수 있다
  };
  const send = async () => {
    const trade: TradeInput = {
      kind: side, proposal_id: p?.id, ticker: (p?.ticker ?? f.ticker).trim().toUpperCase(), trade_date: f.trade_date,
      quantity: clean(f.quantity), price: clean(f.price), fee: clean(f.fee), tax: clean(f.tax), fx_rate: clean(f.fx_rate),
      accident_note: asksNote ? f.note.trim() : undefined,
    };
    let saved;
    try {
      saved = await api.recordTrade(trade, request.idFor(trade));
    } catch (e) {
      const found = errorCode(e) === "incomplete" ? errorDetail(e).accident_codes : undefined;
      if (found && !asksNote) { setCodes(found); return; }
      throw e;
    }
    request.done();
    reset();
    toast(saved.accident_codes.length ? "기록해 주셔서 다행입니다" : "매매를 기록했습니다");
    await refresh();
  };

  return (
    <Win title="📒 매매 기록하기">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Select label="연결할 결재서" value={link} onValue={(v) => { setLink(v); setCodes([]); }}>
          <option value="">고르세요</option>
          {options.map((x) => (
            <option key={x.id} value={x.id}>
              {x.ticker} {KIND[x.side]} · {x.side === "buy" ? usd(x.amount_usd) : `${x.quantity}주`}{displayState(x, now) === "만료" ? " (만료)" : ""}
            </option>
          ))}
          <option value={NONE}>결재 없이 매매</option>
        </Select>
        {link === NONE ? (
          <Select label="매매 종류" value={kind} onValue={(v) => setKind(v as Side)}>
            <option value="buy">매수</option><option value="sell">매도</option>
          </Select>
        ) : null}
        <div className="field-grid">
          <Field label="티커" required maxLength={10} autoCapitalize="characters" readOnly={!!p} value={p?.ticker ?? f.ticker} onValue={(ticker) => set({ ticker })} />
          <Field label="체결일 (뉴욕 날짜)" type="date" required max={newYorkDate(now)} value={f.trade_date} onValue={(trade_date) => set({ trade_date })} />
          <NumberField label="수량" value={f.quantity} onValue={(quantity) => set({ quantity })} />
          <NumberField label="체결 단가 (달러)" value={f.price} onValue={(price) => set({ price })} />
          <NumberField label="수수료 (달러)" value={f.fee} onValue={(fee) => set({ fee })} />
          <NumberField label="세금 (달러)" value={f.tax} onValue={(tax) => set({ tax })} />
          <NumberField label="적용 환율 (원)" hint="나중에 양도소득세 자료를 정리할 때 씁니다" value={f.fx_rate} onValue={(fx_rate) => set({ fx_rate })} />
        </div>
        {asksNote ? (
          <>
            <p className="note warn">{codes.length ? `${accidentText(codes)}. ` : ""}사고로 표시되지만 그대로 저장됩니다. 숨기지 않고 적는 것이 중요합니다.</p>
            <TextArea label="사유 한 줄" value={f.note} onValue={(note) => set({ note })} />
          </>
        ) : null}
        <ErrorNote text={error} />
        <button className="btn btn-primary" disabled={busy || !link}>매매 저장</button>
      </form>
    </Win>
  );
}

function SplitForm({ api, data, refresh, toast, now }: PageProps) {
  const [f, setF] = useState({ ticker: "", before: "", after: "", date: newYorkDate(now) });
  const [typed, setTyped] = useState<string>();
  const { busy, error, run, clear } = useAction();
  const reset = () => { setF({ ...f, ticker: "", before: "", after: "" }); setTyped(undefined); };
  const request = useRequestId({ name: "split", saved: data.trades, onFound: () => { reset(); clear(); toast(FOUND); } });
  const held = data.status.positions.find((p) => p.ticker === f.ticker);
  const [before, after] = [Number(clean(f.before)), Number(clean(f.after))];
  const guess = held && before > 0 && after > 0 ? String(Number(((Number(held.price) * before) / after).toFixed(6))) : "";
  const price = typed ?? guess;
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        const s = { ticker: f.ticker, newShares: after, oldShares: before, price: clean(price), date: f.date };
        await api.recordSplit(s, request.idFor(s));
        request.done();
        reset();
        toast("분할을 반영했습니다. 이 종목의 결재서는 분할 전 가격이라 정리했습니다");
        await refresh();
      }).then(async (ok) => { if (!ok) { request.failed(); await refresh(); } });
    }}>
      <p className="note">10대 1 분할이면 전 1주, 후 10주입니다.</p>
      <div className="field-grid">
        <Select label="분할한 종목" value={f.ticker} onValue={(ticker) => set({ ticker })}>
          <option value="">고르세요</option>
          {data.status.positions.map((p) => <option key={p.ticker}>{p.ticker}</option>)}
        </Select>
        <NumberField label="분할 전 주식 수" value={f.before} onValue={(v) => set({ before: v })} />
        <NumberField label="분할 후 주식 수" value={f.after} onValue={(v) => set({ after: v })} />
        <NumberField label="분할 후 현재가 (달러)" value={price} onValue={setTyped} />
        <Field label="분할일 (뉴욕 날짜)" type="date" required max={newYorkDate(now)} value={f.date} onValue={(date) => set({ date })} />
      </div>
      <ErrorNote text={error} />
      <button className="btn" disabled={busy || !held}>분할 저장</button>
    </form>
  );
}

function InheritForm({ api, refresh, toast }: PageProps) {
  const [rows, setRows] = useState<HoldingInput[]>([]);
  const { busy, error, run } = useAction();
  const request = useRequestId();
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      void run(async () => {
        const list = cleanHoldings(rows);
        await api.recordInherited(list, request.idFor(list));
        request.done();
        setRows([]);
        toast("보유 종목을 등록했습니다");
        await refresh();
      });
    }}>
      <p className="note">창업 전부터 갖고 있었는데 빠뜨린 종목만 넣어 주세요.</p>
      <HoldingRows rows={rows} onChange={setRows} />
      <ErrorNote text={error} />
      <button className="btn" disabled={busy || !rows.length}>보유 종목 저장</button>
    </form>
  );
}

function summary(t: Trade): string {
  if (t.kind === "split") return `${t.quantity.startsWith("-") ? "" : "+"}${num(t.quantity)}주`;
  return `${num(t.quantity)}주 × ${usd(t.price)}`;
}

export default function Trades(props: PageProps) {
  const { api, data, refresh, toast } = props;
  return (
    <div className="page-grid">
      <div className="stack">
        <TradeForm {...props} />
        <Win title="🧾 그 밖의 기록">
          <details><summary>주식 분할·병합</summary><SplitForm {...props} /></details>
          <details><summary>창업 전 보유 종목 추가</summary><InheritForm {...props} /></details>
        </Win>
      </div>
      <Win title="🗂️ 일지 보관실">
        {data.trades.length ? (
          <ul className="records" aria-label="매매 내역">
            {data.trades.map((t) => (
              <li key={t.id} className={t.canceled_at ? "canceled" : ""}>
                <div className="record-head">
                  <b>{t.ticker} {KIND[t.kind]}</b><span>{summary(t)}</span><small>{t.trade_date}</small>
                </div>
                {t.kind === "inherited" && Date.parse(t.created_at) - Date.parse(data.company.founded_at) > GRACE
                  ? <p className="note"><span className="mini-badge yellow">늦은 등록</span> 창업하고 7일이 지나 등록한 보유 종목입니다. 새로 산 주식이라면 취소하고 매매로 적어 주세요.</p> : null}
                {t.accident_codes.length ? <p className="note"><span className="mini-badge yellow">사고</span> {accidentText(t.accident_codes)} — {t.accident_note}</p> : null}
                {t.canceled_at ? <p className="note">취소함: {t.cancel_reason}</p>
                  : <CancelRecord onCancel={async (reason) => { await api.cancelTrade(t.id, reason); toast("기록을 취소했습니다"); await refresh(); }} />}
              </li>
            ))}
          </ul>
        ) : <p className="lead">아직 매매 기록이 없습니다.</p>}
      </Win>
    </div>
  );
}
