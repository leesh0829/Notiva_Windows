import { runPreparedUpdate } from "@/lib/update-admission-core";
import { reserveUpdate } from "@/lib/update-admission";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [recovering, setRecovering] = useState(false);
  const [preparing, setPreparing] = useState(false);
  useLayoutEffect(() => {
    if (preparing && !dialog.current?.open) dialog.current?.showModal();
    else if (!preparing) dialog.current?.close();
  }, [preparing]);
  useEffect(() => {
    if (!recovering) return;
    const timer = setInterval(() => {
      void invoke<string>("embedded_runtime_status").then((status) => {
        if (status === "ready") { setMessage("백엔드를 복구했습니다. 앱을 계속 사용할 수 있습니다."); setRecovering(false); }
      }).catch((error) => { setMessage(`백엔드 복구를 확인해 주세요: ${String(error)}`); setRecovering(false); });
    }, 1000);
    return () => clearInterval(timer);
  }, [recovering]);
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
    let recovery = "";
    try {
      await runPreparedUpdate({
        download: () => update.download(undefined, { timeout: 10 * 60 * 1000 }),
        reserve: reserveUpdate,
        onReserved: () => setPreparing(true),
        prepare: () => invoke<void>("prepare_embedded_runtime_update"),
        install: async () => {
          setMessage("Windows 설치 화면에서 진행해 주세요. 취소 후 앱이 닫히면 다시 실행해 주세요.");
          await update.install({ restartAfterInstall: true });
          await relaunch();
        },
        recover: async () => {
          try {
            recovery = await invoke<string>("recover_embedded_runtime_update");
            const status = await invoke<string>("embedded_runtime_status");
            setRecovering(status === "recovering" || status === "starting");
          } catch { recovery = "백엔드 복구 상태를 확인하지 못했습니다. 진행 중인 작업이 끝난 뒤 앱을 다시 열어 주세요."; }
        },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setMessage(`${detail} ${recovery}`);
    } finally { setPreparing(false); setBusy(false); }

  }
  if (!isTauri()) return null;
  return <aside className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm" aria-live="polite">
    <dialog ref={dialog} onCancel={(event) => event.preventDefault()} className="rounded-lg p-6 backdrop:bg-black/40">
      업데이트를 준비하고 있습니다. 진행 중인 작업이 종료되기를 기다려 주세요.
    </dialog>
    <span>{message || (version ? `새 버전 ${version}을 사용할 수 있습니다.` : "Notiva")}</span>
    <button className="rounded border px-3 py-1" disabled={busy || recovering} onClick={() => void find(true)}>업데이트 확인</button>
    {version && <button className="rounded bg-sky-700 px-3 py-1 text-white" disabled={busy || recovering} onClick={() => void install()}>업데이트</button>}
  </aside>;
}
