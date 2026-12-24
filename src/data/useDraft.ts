import { useState } from "react";

/** 쓰던 내용을 이 기기에 남긴다. 저장할 수 없는 브라우저에서는 화면에만 남는다. */
export function useDraft<T extends object>(key: string, empty: T, prepare: (draft: T) => T = (d) => d) {
  const [draft, setDraft] = useState<T>(() => {
    try { return prepare({ ...empty, ...JSON.parse(localStorage.getItem(key) ?? "{}") }); } catch { return empty; }
  });
  const update = (over: Partial<T>) => {
    const next = { ...draft, ...over };
    setDraft(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 화면에만 남는다 */ }
  };
  const clear = () => { try { localStorage.removeItem(key); } catch { /* 지울 것이 없다 */ } };
  return [draft, update, clear] as const;
}
