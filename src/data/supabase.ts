import { createClient } from "@supabase/supabase-js";
import { createSupabaseApi, type Api } from "./api";

/** 환경 변수가 없으면 null. 화면에서 설정 방법을 안내한다. */
export function connect(): Api | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? createSupabaseApi(createClient(url, key)) : null;
}
