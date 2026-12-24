import { useCallback, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { errorMessage } from "./data/errors";
import type { Source } from "./data/types";

/** label을 주면 화면 낭독기가 찾을 수 있는 구역이 된다. */
export function Win({ title, label, children, className = "" }: { title: string; label?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`win ${className}`} aria-label={label}>
      <div className="win-bar">
        <span>{title}</span>
        <span className="window-controls" aria-hidden="true">—　▢　✕</span>
      </div>
      <div className="win-body">{children}</div>
    </section>
  );
}

type Base = { label: string; hint?: string; value: string; onValue: (value: string) => void };

export function Field({ label, hint, value, onValue, ...rest }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, "value">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => onValue(e.target.value)} autoComplete="off" {...rest} />
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export const NumberField = (props: Base & { placeholder?: string; readOnly?: boolean }) => <Field inputMode="decimal" {...props} />;

export function TextArea({ label, hint, value, onValue, ...rest }: Base & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={2} value={value} onChange={(e) => onValue(e.target.value)} {...rest} />
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function Select({ label, value, onValue, children }: Base & { children: ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onValue(e.target.value)}>{children}</select>
    </div>
  );
}

export const ErrorNote = ({ text }: { text: string }) => (text ? <p className="note error" role="alert">{text}</p> : null);

/** AI가 붙인 출처. https 주소만 링크로 만든다. onlyUnopened면 직접 열지 못한 출처만 표시를 붙인다. */
export const Sources = ({ sources, onlyUnopened }: { sources: Source[]; onlyUnopened?: boolean }) => sources.map((s, i) => (
  <p key={i} className="ai-source">
    🔗 {/^https:\/\//.test(s.url) ? <a className="link-btn" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> : s.title}{" "}
    {s.opened && onlyUnopened ? null : <small>{s.opened ? "원문 확인" : "검색 결과로만 확인"}</small>}
  </p>
));

/** 버튼 하나의 처리 상태. 처리 중에 다시 누르면 무시한다. */
export function useAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(e instanceof Notice ? e.message : errorMessage(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => setError(""), []);
  return { busy, error, run, clear };
}

/** 서버에 보내기 전에 화면에서 알려줄 말 */
export class Notice extends Error {}

/**
 * 같은 내용을 다시 보내면 같은 번호를, 내용이 바뀌거나 저장에 성공하면 새 번호를 준다.
 * keep을 주면 화면을 옮겨도 번호를 잊지 않고, 실패한 줄 알았던 기록이 saved에 있으면 onFound를 부른다.
 */
export function useRequestId(keep?: { name: string; saved: { request_id: string }[]; onFound: () => void }) {
  const storage = keep && `office.request.${keep.name}`;
  const [last] = useState(() => {
    const empty = { key: "", id: "", failed: false };
    try { return { ...empty, ...JSON.parse((storage && sessionStorage.getItem(storage)) || "{}"), failed: true }; } catch { return empty; }
  });
  const write = () => {
    if (!storage) return;
    try { if (last.id) sessionStorage.setItem(storage, JSON.stringify(last)); else sessionStorage.removeItem(storage); } catch { /* 저장할 수 없으면 화면을 옮길 때 잊는다 */ }
  };
  const request = {
    idFor(payload: unknown): string {
      const key = JSON.stringify(payload);
      if (last.key !== key) Object.assign(last, { key, id: crypto.randomUUID() });
      last.failed = false;
      write();
      return last.id;
    },
    done() { Object.assign(last, { key: "", id: "", failed: false }); write(); },
    failed() { last.failed = true; },
  };
  const found = !!last.id && !!keep?.saved.some((r) => r.request_id === last.id);
  useEffect(() => {
    if (!found || !last.failed) return;
    request.done();
    keep!.onFound();
  });
  return request;
}

export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
