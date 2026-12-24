import { useState } from "react";
import { ErrorNote, Field, useAction } from "../ui";

/** 기록은 지우지 않는다. 사유를 남기고 취소 표시만 한다. */
export default function CancelRecord({ label = "취소하기", confirm = "기록 취소", onCancel }: { label?: string; confirm?: string; onCancel: (reason: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  if (!open) return <button type="button" className="link-btn" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="cancel-box">
      <Field label="취소 사유" value={reason} onValue={setReason} />
      <ErrorNote text={error} />
      <div className="btn-row">
        <button type="button" className="btn" disabled={busy || !reason.trim()}
          onClick={() => void run(async () => { await onCancel(reason.trim()); setOpen(false); setReason(""); })}>{confirm}</button>
        <button type="button" className="link-btn" onClick={() => setOpen(false)}>그대로 두기</button>
      </div>
    </div>
  );
}
