import { useUpdateBlocker } from "@/lib/update-admission";
"use client";

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { clearStoredToken } from "@/lib/api";
import { syncEmbeddedRuntimeConfig } from "@/lib/native-runtime";
import { Button } from "@/components/ui/button";
import type { AiProvider, ExecutionMode } from "@/lib/runtime-config";
import { getRuntimeConfig, getResolvedApiBase, saveRuntimeConfig } from "@/lib/runtime-config";

export default function SettingsPage() {
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("desktop_embedded");
  const [aiProvider, setAiProvider] = useState<AiProvider>("openai_cloud");
  const [apiBase, setApiBase] = useState("");
  const [embeddedBackendPort, setEmbeddedBackendPort] = useState("8765");
  const [devUserId, setDevUserId] = useState("");
  const [devJwt, setDevJwt] = useState("");
  const [enableDevAutoAuth, setEnableDevAutoAuth] = useState(false);
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUpdateBlocker(dirty || isSaving, "설정을 저장한 뒤 업데이트해 주세요.");

  useEffect(() => {
    const config = getRuntimeConfig();
    setExecutionMode(config.executionMode);
    setAiProvider(config.aiProvider);
    setApiBase(config.apiBase);
    setEmbeddedBackendPort(String(config.embeddedBackendPort));
    setDevUserId(config.devUserId);
    setDevJwt(config.devJwt);
    setEnableDevAutoAuth(config.enableDevAutoAuth);
    setOpenAiApiKey(config.openAiApiKey);
  }, []);

  async function onSave() {
    setIsSaving(true);
    const saved = saveRuntimeConfig({
      executionMode,
      aiProvider,
      apiBase,
      embeddedBackendPort: Number(embeddedBackendPort),
      devUserId,
      devJwt,
      enableDevAutoAuth,
      openAiApiKey,
    });

    let message = `앱 설정을 저장했습니다. 현재 연결 대상: ${getResolvedApiBase(saved) || "앱 내부 로컬 엔진(설계 단계)"}`;

    try {
      if (saved.executionMode === "desktop_embedded") {
        const syncResult = await syncEmbeddedRuntimeConfig(saved);
        if (syncResult) {
          message += " 내장 백엔드 런타임 설정에도 반영했습니다.";
          if (syncResult.restartRequired) {
            message += " 포트 변경은 앱을 다시 실행해야 반영됩니다.";
          }
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "알 수 없는 오류";
      message += ` 내장 백엔드 런타임 동기화는 실패했습니다: ${detail}`;
    }

    setSavedMessage(message);
    setIsSaving(false);
    setDirty(false);
  }

  function onResetToken() {
    clearStoredToken();
    setSavedMessage("저장된 로그인 토큰을 삭제했습니다.");
  }

  return (
    <section onChangeCapture={() => setDirty(true)} className="mx-auto w-full max-w-3xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">앱 설정</h1>
        <p className="mt-2 text-sm text-slate-600">
          이제 설정의 기준은 서버 IP가 아니라 실행 모드입니다. Windows는 내장 백엔드, Android는 독립형 로컬 데이터 계층을
          목표로 두고, 원격 서버 모드는 보조 옵션으로만 유지합니다.
        </p>

        <div className="mt-6 grid gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">실행 모드</label>
            <select
              className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={executionMode}
              onChange={(event) => setExecutionMode(event.target.value as ExecutionMode)}
            >
              <option value="desktop_embedded">Windows 내장 백엔드</option>
              <option value="android_standalone">Android 독립 실행형</option>
              <option value="remote_api">외부 서버 연동</option>
            </select>
            <p className="text-xs text-slate-500">
              Windows는 프로그램 내부에서 Python 백엔드를 같이 띄우는 방향이고, Android는 앱 내부 로컬 데이터 계층으로
              재구성할 예정입니다.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">AI 제공자</label>
            <select
              className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={aiProvider}
              onChange={(event) => setAiProvider(event.target.value as AiProvider)}
            >
              <option value="openai_cloud">OpenAI Cloud</option>
              <option value="on_device">온디바이스 처리</option>
              <option value="disabled">AI 기능 비활성</option>
            </select>
          </div>

          {executionMode === "desktop_embedded" ? (
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Windows 내장 백엔드 포트</label>
              <input
                className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
                value={embeddedBackendPort}
                onChange={(event) => setEmbeddedBackendPort(event.target.value)}
                placeholder="8765"
              />
              <p className="text-xs text-slate-500">기본값은 `http://127.0.0.1:8765` 입니다.</p>
            </div>
          ) : null}

          {executionMode === "remote_api" ? (
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">외부 API 서버 주소</label>
              <input
                className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
                value={apiBase}
                onChange={(event) => setApiBase(event.target.value)}
                placeholder="예: http://192.168.0.10:8000"
              />
            </div>
          ) : null}

          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">OpenAI API Key</label>
            <textarea
              className="min-h-[96px] w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={openAiApiKey}
              onChange={(event) => setOpenAiApiKey(event.target.value)}
              placeholder="Windows 내장 백엔드 또는 Android 독립형 AI 모듈에서 사용할 키"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">개발용 사용자 ID</label>
            <input
              className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={devUserId}
              onChange={(event) => setDevUserId(event.target.value)}
              placeholder="00000000-0000-0000-0000-000000000001"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">개발용 JWT</label>
            <textarea
              className="min-h-[120px] w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={devJwt}
              onChange={(event) => setDevJwt(event.target.value)}
              placeholder="필요한 경우 토큰을 직접 저장합니다."
            />
          </div>

          <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={enableDevAutoAuth}
              onChange={(event) => setEnableDevAutoAuth(event.target.checked)}
            />
            개발용 자동 로그인(`/auth/dev-token`) 사용
          </label>
        </div>

        {savedMessage ? <p className="mt-4 text-sm text-emerald-700">{savedMessage}</p> : null}

        <div className="mt-6 flex flex-wrap gap-3">
          <Button type="button" onClick={onSave}>
            {isSaving ? "저장 중..." : "설정 저장"}
          </Button>
          <Button type="button" variant="outline" onClick={onResetToken}>
            저장된 토큰 삭제
          </Button>
          <Button type="button" variant="secondary" asChild>
            <Link to="/login">로그인으로 이동</Link>
          </Button>
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">현재 연결 해석</p>
          <p className="mt-1">
            {executionMode === "android_standalone"
              ? "Android 독립 실행형은 로컬 데이터 계층과 AI 모듈로 재구성 예정입니다."
              : `현재 앱이 바라볼 기본 엔드포인트는 ${getResolvedApiBase({
                  ...getRuntimeConfig(),
                  executionMode,
                  aiProvider,
                  apiBase,
                  embeddedBackendPort: Number(embeddedBackendPort) || 8765,
                  devUserId,
                  devJwt,
                  enableDevAutoAuth,
                  openAiApiKey,
                })} 입니다.`}
          </p>
        </div>
      </div>
    </section>
  );
}
