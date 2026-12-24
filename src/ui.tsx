import { useCallback, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { errorMessage } from "./data/errors";

export function Win({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`win ${className}`}>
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
  return { busy, error, run };
}

/** 서버에 보내기 전에 화면에서 알려줄 말 */
export class Notice extends Error {}

/** 같은 내용을 다시 보내면 같은 번호를, 내용이 바뀌거나 저장에 성공하면 새 번호를 준다. */
export function useRequestId() {
  const last = useRef({ key: "", id: "" });
  return {
    idFor(payload: unknown): string {
      const key = JSON.stringify(payload);
      if (last.current.key !== key) last.current = { key, id: crypto.randomUUID() };
      return last.current.id;
    },
    done() { last.current = { key: "", id: "" }; },
  };
}

export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
