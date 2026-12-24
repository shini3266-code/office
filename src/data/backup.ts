import { seoulDate } from "./time";
import type { Backup } from "./types";

export function backupFile(b: Backup): { name: string; blob: Blob } {
  return {
    name: `office-backup-${seoulDate(new Date(b.exported_at))}.json`,
    blob: new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }),
  };
}

export function download({ name, blob }: { name: string; blob: Blob }) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
