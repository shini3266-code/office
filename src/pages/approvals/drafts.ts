// 서버 저장이 확인될 때까지 쓰던 글을 이 기기에 남겨 둔다.
import type { Draft } from "../../data/types";

const PREFIX = "office.draft.";

export function keepLocal(id: string, draft: Draft) {
  try { localStorage.setItem(PREFIX + id, JSON.stringify(draft)); } catch { /* 저장 공간이 없으면 서버 저장에 맡긴다 */ }
}
export function dropLocal(id: string) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* 위와 같다 */ }
}
export function localDrafts(): Record<string, Draft> {
  const found: Record<string, Draft> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(PREFIX)) continue;
      const draft = JSON.parse(localStorage.getItem(key)!) as Draft;
      if (draft?.memo && (draft.side === "buy" || draft.side === "sell")) found[key.slice(PREFIX.length)] = draft;
    }
  } catch { /* 읽을 수 없으면 서버에 저장된 글만 쓴다 */ }
  return found;
}
