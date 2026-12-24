import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import { errorMessage } from "./errors";
import type { CompanyData } from "./types";

/** 모든 화면이 받는 공통 값 */
export type Ctx = { api: Api; data: CompanyData; refresh: () => Promise<void>; toast: (message: string) => void };

export function useCompany(api: Api, enabled: boolean) {
  const [data, setData] = useState<CompanyData | null>();
  const [error, setError] = useState("");
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await api.load();
      if (turn !== latest.current) return; // 더 나중에 시작한 새로고침이 있으면 버린다
      setData(next);
      setError("");
    } catch (e) {
      if (turn === latest.current) setError(errorMessage(e));
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) {
      latest.current += 1;
      setData(undefined);
      setError("");
      return;
    }
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [enabled, refresh]);

  /** undefined: 불러오는 중, null: 창업 전 */
  return { data, error, refresh };
}
