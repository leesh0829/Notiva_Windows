import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const KEY = "notiva.lastUpdateCheck";
/** Signed Tauri updates are optional; offline checks never block recordings/navigation. */
export function UpdateNotice() {
  const available = useRef<Update | null>(null);
  const [version, setVersion] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  async function find(manual: boolean) {
    if (!isTauri() || busy) return;
    setBusy(true);
    try {
      const update = await check({ timeout: 15000 });
      if (!mounted.current) { await update?.close(); return; }
      await available.current?.close(); available.current = update;
      setVersion(update?.version ?? "");
      if (manual) setMessage(update ? `새 버전 ${update.version}이 있습니다.` : "최신 버전입니다.");
    } catch { if (manual && mounted.current) setMessage("업데이트를 확인하지 못했습니다. 나중에 다시 시도해 주세요."); }
    finally { if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    mounted.current = true;
    if (isTauri()) {
      try { const last = Number(localStorage.getItem(KEY) ?? 0); const now = Date.now();
        if (now < last || now - last >= 15 * 60 * 1000) { localStorage.setItem(KEY, String(now)); void find(false); }
      } catch { void find(false); }
    }
    return () => { mounted.current = false; void available.current?.close(); available.current = null; };
  }, []);
  async function install() {
    const update = available.current;
    if (!update || busy || !window.confirm("녹음·분석과 편집을 마친 뒤 업데이트해 주세요. 다운로드 후 Windows 설치 화면을 열까요?")) return;
    setBusy(true); setMessage("서명된 업데이트를 다운로드하고 있습니다…");
    try {
      await update.download(undefined, { timeout: 10 * 60 * 1000 });
      setMessage("다운로드를 확인했습니다. Windows 설치 화면에서 진행해 주세요.");
      await update.install({ restartAfterInstall: true });
      await relaunch();
    } catch { setMessage("업데이트를 완료하지 못했습니다. 앱을 계속 사용할 수 있습니다."); setBusy(false); }
  }
  if (!isTauri()) return null;
  return <aside className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm" aria-live="polite">
    <span>{message || (version ? `새 버전 ${version}을 사용할 수 있습니다.` : "Notiva")}</span>
    <button className="rounded border px-3 py-1" disabled={busy} onClick={() => void find(true)}>업데이트 확인</button>
    {version && <button className="rounded bg-sky-700 px-3 py-1 text-white" disabled={busy} onClick={() => void install()}>업데이트</button>}
  </aside>;
}
