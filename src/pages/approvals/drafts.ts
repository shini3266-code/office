// 서버 저장이 확인될 때까지 쓰던 글을 이 기기에 남겨 둔다.
import type { Draft } from "../../data/types";

const PREFIX = "office.draft.";

/** base: 이 글이 출발한 서버 글의 저장 시각. 서버에 간 적이 없으면 null */
export type LocalDraft = { draft: Draft; base: string | null };

export function keepLocal(id: string, draft: Draft, base: string | null) {
  try { localStorage.setItem(PREFIX + id, JSON.stringify({ draft, base })); } catch { /* 저장 공간이 없으면 서버 저장에 맡긴다 */ }
}
export function dropLocal(id: string) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* 위와 같다 */ }
}
export function localDrafts(): Record<string, LocalDraft> {
  const found: Record<string, LocalDraft> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(PREFIX)) continue;
      const { draft, base } = JSON.parse(localStorage.getItem(key)!) as LocalDraft;
      if (draft?.memo && (draft.side === "buy" || draft.side === "sell")) found[key.slice(PREFIX.length)] = { draft, base };
    }
  } catch { /* 읽을 수 없으면 서버에 저장된 글만 쓴다 */ }
  return found;
}
