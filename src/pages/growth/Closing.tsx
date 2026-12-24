import { useState } from "react";
import { accidentText } from "../../data/accidents";
import { errorDetail } from "../../data/errors";
import { clean, num, usd } from "../../data/format";
import { LESSONS, monthName } from "../../data/growth";
import type { MonthClosing, Trade, TradeReviewInput } from "../../data/types";
import { useDraft } from "../../data/useDraft";
import type { Ctx } from "../../data/useCompany";
import { ErrorNote, Field, NumberField, Select, TextArea, useAction, Win } from "../../ui";

type Form = { cash: string; quantities: Record<string, string>; extra: { ticker: string; quantity: string }[]; reason: string; note: string };
export type ClosingResult = Pick<MonthClosing, "month" | "points_close" | "points_review" | "points_accident" | "building">;
const EMPTY: Form = { cash: "", quantities: {}, extra: [], reason: "", note: "" };

const plain = (v: string) => {
  const [int, frac = ""] = clean(v).split(".");
  return `${int.replace(/^0+(?=\d)/, "")}.${frac.replace(/0+$/, "")}`;
};
const differs = (typed: string | undefined, app: string) => !!typed?.trim() && plain(typed) !== plain(app);

function ReviewForm({ trade, api, refresh, toast }: Ctx & { trade: Trade }) {
  const [f, update, clear] = useDraft(`office.review.${trade.id}`, { premise: "", plan: "", tag: "", lesson: "" });
  const { busy, error, run } = useAction();
  const ready = f.premise && f.plan && f.tag && f.lesson.trim();
  return (
    <fieldset className="row-card">
      <legend>{trade.ticker} {num(trade.quantity)}주 매도 · {trade.trade_date} · {usd(trade.price)}</legend>
      <div className="field-grid">
        <Select label="산 근거가 맞았나요?" value={f.premise} onValue={(premise) => update({ premise })}>
          <option value="">골라 주세요</option><option value="yes">맞았다</option><option value="partly">일부만 맞았다</option><option value="no">틀렸다</option>
        </Select>
        <Select label="매도 조건을 지켰나요?" value={f.plan} onValue={(plan) => update({ plan })}>
          <option value="">골라 주세요</option><option value="yes">지켰다</option><option value="no">지키지 못했다</option>
        </Select>
        <Select label="가장 큰 교훈" value={f.tag} onValue={(tag) => update({ tag })}>
          <option value="">골라 주세요</option>{Object.entries(LESSONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      <TextArea label="다음에 바꿀 점" value={f.lesson} onValue={(lesson) => update({ lesson })} />
      <ErrorNote text={error} />
      <button type="button" className="btn" disabled={busy || !ready} onClick={() => void run(async () => {
        await api.saveTradeReview(trade.id, { premise: f.premise as TradeReviewInput["premise"], followed_plan: f.plan === "yes", tag: f.tag as TradeReviewInput["tag"], lesson: f.lesson.trim() });
        clear();
        toast("복기를 저장했습니다");
        await refresh();
      })}>{trade.ticker} 복기 저장</button>
    </fieldset>
  );
}

function FollowupForm({ trade, api, refresh, toast }: Ctx & { trade: Trade }) {
  const [{ text }, update, clear] = useDraft(`office.followup.${trade.id}`, { text: "" });
  const { busy, error, run } = useAction();
  return (
    <fieldset className="row-card">
      <legend>{trade.ticker} · {trade.trade_date}</legend>
      <p className="note">{accidentText(trade.accident_codes)}. 그때 적은 사유: {trade.accident_note}</p>
      <Field label={`${trade.ticker} 재발 방지책`} hint="다음에 같은 상황이 오면 무엇을 다르게 할지 한 줄로" value={text} onValue={(v) => update({ text: v })} />
      <ErrorNote text={error} />
      <button type="button" className="btn" disabled={busy || !text.trim()} onClick={() => void run(async () => {
        await api.saveAccidentFollowup(trade.id, text.trim());
        clear();
        toast("재발 방지책을 저장했습니다");
        await refresh();
      })}>{trade.ticker} 재발 방지책 저장</button>
    </fieldset>
  );
}

const pick = (trades: Trade[], ids: number[]) => ids.flatMap((id) => trades.find((t) => t.id === id) ?? []);
const Reviews = (ctx: Ctx) => pick(ctx.data.trades, ctx.data.growth.status.to_review).map((t) => <ReviewForm key={t.id} {...ctx} trade={t} />);
const Followups = (ctx: Ctx) => pick(ctx.data.trades, ctx.data.growth.status.to_follow_up).map((t) => <FollowupForm key={t.id} {...ctx} trade={t} />);

/** 결산할 달이 아닐 때도 남은 복기와 재발 방지책을 미리 쓴다. */
export function Leftovers(ctx: Ctx) {
  const { to_review, to_follow_up } = ctx.data.growth.status;
  if (!to_review.length && !to_follow_up.length) return null;
  return (
    <Win title="✍️ 미리 쓰는 복기와 재발 방지책">
      <p className="lead">지금 써 두면 다음 월 결산에서 바로 점수를 받습니다.</p>
      <Reviews {...ctx} />
      <Followups {...ctx} />
    </Win>
  );
}

export default function Closing({ month, onDone, ...ctx }: Ctx & { month: string; onDone: (result: ClosingResult) => void }) {
  const { api, data, refresh } = ctx;
  const { status, trades, growth } = data;
  const isHeld = (ticker: string) => status.positions.some((p) => p.ticker === ticker.trim().toUpperCase());
  // 앱에 없던 종목을 그사이 기록했다면 적어 둔 수량을 원래 칸으로 옮긴다
  const [f, update, clear] = useDraft<Form>(`office.closing.${month}`, EMPTY, (d) => ({
    ...d,
    quantities: { ...Object.fromEntries(d.extra.filter((x) => isHeld(x.ticker)).map((x) => [x.ticker.trim().toUpperCase(), x.quantity])), ...d.quantities },
    extra: d.extra.filter((x) => !isHeld(x.ticker)),
  }));
  const [serverDiff, setServerDiff] = useState(false);
  const { busy, error, run } = useAction();
  const name = monthName(month);
  const doubled = f.extra.filter((x) => isHeld(x.ticker)).map((x) => x.ticker.trim().toUpperCase());

  const stale = status.positions.filter((p) => p.price_stale).map((p) => p.ticker);
  const diffs = [
    ...(differs(f.cash, status.cash) ? [`현금: 앱 ${usd(status.cash)}, 증권사 ${usd(clean(f.cash))}`] : []),
    ...status.positions.filter((p) => differs(f.quantities[p.ticker], p.quantity)).map((p) => `${p.ticker}: 앱 ${num(p.quantity)}주, 증권사 ${clean(f.quantities[p.ticker])}주`),
    ...f.extra.filter((x) => !isHeld(x.ticker) && x.ticker.trim() && x.quantity.trim()).map((x) => `${x.ticker.trim().toUpperCase()}: 앱 0주, 증권사 ${clean(x.quantity)}주`),
  ];
  const toReview = pick(trades, growth.status.to_review);
  const toFollow = pick(trades, growth.status.to_follow_up);
  const points = 40 + (toReview.length ? 0 : 30) + (toFollow.length ? 0 : 30);
  const left = [toReview.length ? `복기 ${toReview.length}건` : "", toFollow.length ? `재발 방지책 ${toFollow.length}건` : ""].filter(Boolean).join("과 ");
  const filled = f.cash.trim() && !doubled.length && status.positions.every((p) => f.quantities[p.ticker]?.trim()) && f.note.trim() && (!diffs.length || f.reason.trim());

  const finish = () => run(async () => {
    try {
      const result = await api.closeMonth(month, {
        cash: clean(f.cash),
        holdings: [
          ...status.positions.map((p) => ({ ticker: p.ticker, quantity: clean(f.quantities[p.ticker]) })),
          ...f.extra.filter((x) => x.ticker.trim()).map((x) => ({ ticker: x.ticker.trim().toUpperCase(), quantity: clean(x.quantity) })),
        ],
        ...(diffs.length || serverDiff ? { mismatch_note: f.reason.trim() } : {}),
        note: f.note.trim(),
      });
      clear();
      onDone(result);
      await refresh();
    } catch (e) {
      if (errorDetail(e).mismatches) setServerDiff(true);
      throw e;
    }
  });

  return (
    <Win title={`🗓️ ${name} 결산`}>
      <p className="lead">증권사 화면과 기록을 맞추고 지난 결정을 돌아봅니다. 아무것도 사지 않은 달도 똑같이 100점입니다.</p>
      {stale.length ? (
        <div className="note warn">{stale.join(", ")} 현재가가 오래됐습니다. 새 가격을 입력하고 돌아와 주세요. <a className="link-btn" href="#capital">현재가 입력하러 가기</a></div>
      ) : null}

      <h3 className="form-title">1. 증권사 잔고 옮겨 적기</h3>
      <div className="field-grid">
        <NumberField label="증권사 현금 (달러)" value={f.cash} onValue={(cash) => update({ cash })} />
        {status.positions.map((p) => (
          <NumberField key={p.ticker} label={`${p.ticker} 수량`} value={f.quantities[p.ticker] ?? ""} onValue={(v) => update({ quantities: { ...f.quantities, [p.ticker]: v } })} />
        ))}
        {f.extra.map((x, i) => {
          const set = (over: object) => update({ extra: f.extra.map((y, j) => (j === i ? { ...y, ...over } : y)) });
          return [
            <Field key={`t${i}`} label={`더한 종목 ${i + 1} 티커`} value={x.ticker} onValue={(ticker) => set({ ticker })} />,
            <NumberField key={`q${i}`} label={`더한 종목 ${i + 1} 수량`} value={x.quantity} onValue={(quantity) => set({ quantity })} />,
          ];
        })}
      </div>
      <button type="button" className="link-btn" onClick={() => update({ extra: [...f.extra, { ticker: "", quantity: "" }] })}>앱에 없는 종목 더하기</button>
      {f.extra.map((_, i) => <button key={i} type="button" className="link-btn" onClick={() => update({ extra: f.extra.filter((_, j) => j !== i) })}>더한 종목 {i + 1} 빼기</button>)}
      {doubled.map((t) => <p key={t} className="note warn">{t}은(는) 위에 이미 칸이 있습니다. 더한 종목에서 빼 주세요.</p>)}
      {diffs.length || serverDiff ? (
        <div className="row-card">
          <div className="note warn">앱의 기록과 다릅니다.<ul>{diffs.map((d) => <li key={d}>{d}</li>)}</ul></div>
          <p className="note">빠뜨린 기록이 있으면 먼저 적어 주세요. 여기 쓴 내용은 남아 있습니다.</p>
          <div className="btn-row"><a className="link-btn" href="#trades">매매 기록하러 가기</a><a className="link-btn" href="#capital">입출금 기록하러 가기</a></div>
          <TextArea label="다른 이유" value={f.reason} onValue={(reason) => update({ reason })} />
        </div>
      ) : null}

      <h3 className="form-title">2. 판 종목 복기</h3>
      {toReview.length ? <Reviews {...ctx} /> : <p className="note">더 쓸 복기가 없습니다.</p>}

      <h3 className="form-title">3. 사고 재발 방지</h3>
      {toFollow.length ? <Followups {...ctx} /> : <p className="note">더 쓸 재발 방지책이 없습니다.</p>}

      <h3 className="form-title">4. 마무리</h3>
      <TextArea label="한 달을 한 줄로 적으면" value={f.note} onValue={(note) => update({ note })} />
      <p className={left ? "note warn" : "note"}>{left ? `지금 마치면 ${points}점입니다. 남은 ${left}을 쓰면 100점입니다.` : "지금 마치면 100점입니다."}</p>
      <ErrorNote text={error} />
      <button type="button" className="btn btn-primary" disabled={busy || !filled || stale.length > 0} onClick={() => void finish()}>{name} 결산 마치기</button>
    </Win>
  );
}
