import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./globals.css";
import "./office.css";
import "./pages.css";
import { connect } from "./data/supabase";
import Shell from "./Shell";

const api = connect();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {api ? <Shell api={api} /> : (
      <main className="page-shell"><p className="note error">
        연결 설정이 없습니다. .env.example을 .env.local로 복사하고 Supabase 주소와 공개용 키를 넣어 주세요.
      </p></main>
    )}
  </StrictMode>,
);
