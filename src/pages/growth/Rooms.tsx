import { useState, type ReactNode } from "react";
import { CATS, closingPoints, DECOR, LESSONS, lessonRanking, monthName, quarterOf, roomInfo, ROOM_IDS, timeline } from "../../data/growth";
import { seoulDate, seoulDay } from "../../data/time";
import type { Cat, Decor, RoomId } from "../../data/types";
import { useDraft } from "../../data/useDraft";
import { ErrorNote, Field, Select, TextArea, useAction, Win } from "../../ui";
import type { PageProps } from "./GrowthPage";

function Archive({ data }: PageProps) {
  const [word, setWord] = useState("");
  const { closings, tradeReviews } = data.growth;
  const entries = [
    ...closings.map((c) => ({ at: c.closed_at, title: `${c.month.slice(0, 4)}년 ${monthName(c.month)} 결산 · ${closingPoints(c)}점`, text: [c.note, c.mismatch_note].filter(Boolean).join(" / ") })),
    ...tradeReviews.map((r) => ({ at: r.created_at, title: `${data.trades.find((t) => t.id === r.trade_id)?.ticker ?? "매도"} 복기 · ${LESSONS[r.tag]}`, text: r.lesson })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const found = entries.filter((e) => `${e.title} ${e.text}`.toLowerCase().includes(word.trim().toLowerCase()));
  return (
    <>
      <Field label="찾기" placeholder="종목이나 낱말" value={word} onValue={setWord} />
      {found.length ? (
        <ul className="records">{found.map((e, i) => <li key={i}><div className="record-head"><b>{e.title}</b><small>{seoulDay(e.at)}</small></div><p className="note">{e.text}</p></li>)}</ul>
      ) : <p className="note">{entries.length ? "찾은 기록이 없습니다." : "아직 보관한 기록이 없습니다."}</p>}
    </>
  );
}

function Study({ data }: PageProps) {
  const ranking = lessonRanking(data.growth.tradeReviews);
  if (!ranking.length) return <p className="note">아직 복기가 없습니다.</p>;
  return <ul className="tally">{ranking.map((x) => <li key={x.tag}><span>{LESSONS[x.tag]}</span><b>{x.count}번</b></li>)}</ul>;
}

function History({ data }: PageProps) {
  return <ul className="timeline">{timeline(data).map((e, i) => <li key={i}><i aria-hidden="true">{e.icon}</i><span>{e.text}</span><small>{seoulDay(e.at)}</small></li>)}</ul>;
}

function Letters({ api, data, refresh, toast, now }: PageProps) {
  const [{ body }, update, clear] = useDraft("office.letter", { body: "" });
  const { busy, error, run } = useAction();
  const { letters } = data.growth;
  const written = letters.some((l) => l.quarter === quarterOf(seoulDate(now)));
  return (
    <>
      {written ? <p className="note">이번 분기 편지는 봉했습니다. 다음 분기에 또 쓸 수 있습니다.</p> : (
        <>
          <TextArea label="1년 뒤의 나에게" rows={5} maxLength={5000} hint="봉하면 고칠 수 없고 1년 뒤에 열립니다" value={body} onValue={(v) => update({ body: v })} />
          <ErrorNote text={error} />
          <button className="btn" disabled={busy || !body.trim()} onClick={() => void run(async () => {
            await api.writeLetter(body.trim());
            update({ body: "" });
            clear();
            toast("편지를 봉했습니다");
            await refresh();
          })}>편지 봉하기</button>
        </>
      )}
      <ul className="records">
        {letters.map((l) => (
          <li key={l.id}>
            <div className="record-head"><b>{seoulDay(l.written_at)}의 편지</b></div>
            {Date.parse(l.opens_at) <= now.getTime() ? <p className="letter">{l.body}</p> : <p className="note">✉️ {seoulDay(l.opens_at)}에 열립니다.</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

function GardenForm({ api, data, refresh, toast }: PageProps) {
  const [garden, setGarden] = useState(data.growth.status.garden);
  const { busy, error, run } = useAction();
  return (
    <>
      <Select label="고양이" value={garden.cat} onValue={(cat) => setGarden({ ...garden, cat: cat as Cat })}>
        {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select>
      <div className="btn-row">
        {(Object.keys(DECOR) as Decor[]).map((d) => (
          <label key={d} className="check"><input type="checkbox" checked={garden.decor.includes(d)}
            onChange={(e) => setGarden({ ...garden, decor: e.target.checked ? [...garden.decor, d] : garden.decor.filter((x) => x !== d) })} />{DECOR[d]}</label>
        ))}
      </div>
      <ErrorNote text={error} />
      <button className="btn" disabled={busy} onClick={() => void run(async () => { await api.saveGarden(garden); toast("정원을 꾸몄습니다"); await refresh(); })}>정원 저장</button>
    </>
  );
}

const CONTENT: Record<RoomId, (props: PageProps) => ReactNode> = { brand: Archive, strategy2: Study, reels: History, carousel: Letters, partner: GardenForm };

export default function Rooms(props: PageProps) {
  const { rooms, open_promotion_id } = props.data.growth.status;
  const closed = ROOM_IDS.filter((id) => !rooms.includes(id));
  return (
    <>
      {rooms.map((id) => {
        const room = roomInfo(id);
        const Content = CONTENT[id];
        return <Win key={id} title={`${room.icon} ${room.name}`} label={room.name}><Content {...props} /></Win>;
      })}
      {closed.length && !open_promotion_id ? (
        <Win title="🔒 아직 열지 않은 방" label="아직 열지 않은 방">
          <ul className="brief-list">{closed.map((id) => <li key={id}><b>{roomInfo(id).name}</b>: {roomInfo(id).task}</li>)}</ul>
          <p className="note">승진하면 하나씩 열립니다. 첫 월 결산을 마치면 첫 방을 엽니다.</p>
        </Win>
      ) : null}
    </>
  );
}
