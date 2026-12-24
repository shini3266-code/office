import { useState } from "react";
import type { Api } from "../data/api";
import { ErrorNote, Field, useAction, Win } from "../ui";

export default function Login({ api, onDone }: { api: Api; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Win title="🔑 출근 확인" className="narrow">
      <h1 className="page-title">대표 전용 출입구</h1>
      <form onSubmit={(e) => {
        e.preventDefault();
        void run(async () => { await api.signIn(email.trim(), password); onDone(); });
      }}>
        <Field label="이메일" type="email" autoComplete="username" required value={email} onValue={setEmail} />
        <Field label="비밀번호" type="password" autoComplete="current-password" required value={password} onValue={setPassword} />
        <ErrorNote text={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? "확인 중…" : "출근하기"}</button>
      </form>
    </Win>
  );
}
