"use client";

export type ExecutionMode = "desktop_embedded" | "android_standalone" | "remote_api";
export type AiProvider = "openai_cloud" | "on_device" | "disabled";

export interface RuntimeConfig {
  executionMode: ExecutionMode;
  aiProvider: AiProvider;
  apiBase: string;
  embeddedBackendPort: number;
  devUserId: string;
  devJwt: string;
  enableDevAutoAuth: boolean;
  openAiApiKey: string;
}

const STORAGE_KEY = "notiva_runtime_config";
const CHANGE_EVENT = "notiva-runtime-config-change";

const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = {
  executionMode: "desktop_embedded",
  aiProvider: "openai_cloud",
  apiBase: "",
  embeddedBackendPort: 8765,
  devUserId: "00000000-0000-0000-0000-000000000001",
  devJwt: "",
  enableDevAutoAuth: false,
  openAiApiKey: "",
};

function normalizeApiBase(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function sanitizeConfig(input: Partial<RuntimeConfig>): RuntimeConfig {
  const executionMode = input.executionMode ?? DEFAULT_RUNTIME_CONFIG.executionMode;
  const embeddedBackendPort = Number(input.embeddedBackendPort ?? DEFAULT_RUNTIME_CONFIG.embeddedBackendPort);
  return {
    executionMode,
    aiProvider: input.aiProvider ?? DEFAULT_RUNTIME_CONFIG.aiProvider,
    apiBase: normalizeApiBase(input.apiBase ?? DEFAULT_RUNTIME_CONFIG.apiBase),
    embeddedBackendPort: Number.isFinite(embeddedBackendPort) ? Math.max(1024, Math.floor(embeddedBackendPort)) : 8765,
    devUserId: (input.devUserId ?? DEFAULT_RUNTIME_CONFIG.devUserId).trim(),
    devJwt: (input.devJwt ?? DEFAULT_RUNTIME_CONFIG.devJwt).trim(),
    enableDevAutoAuth: Boolean(input.enableDevAutoAuth),
    openAiApiKey: (input.openAiApiKey ?? DEFAULT_RUNTIME_CONFIG.openAiApiKey).trim(),
  };
}

export function getRuntimeConfig(): RuntimeConfig {
  if (typeof window === "undefined") {
    return DEFAULT_RUNTIME_CONFIG;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return DEFAULT_RUNTIME_CONFIG;
  }

  try {
    return sanitizeConfig(JSON.parse(raw) as Partial<RuntimeConfig>);
  } catch {
    return DEFAULT_RUNTIME_CONFIG;
  }
}

export function saveRuntimeConfig(input: Partial<RuntimeConfig>): RuntimeConfig {
  const next = sanitizeConfig(input);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return next;
}

export function subscribeRuntimeConfig(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

export function getResolvedApiBase(config = getRuntimeConfig()): string {
  if (config.executionMode === "desktop_embedded") {
    return `http://127.0.0.1:${config.embeddedBackendPort}`;
  }
  if (config.executionMode === "remote_api") {
    return config.apiBase;
  }
  return "";
}

export function hasUsableApiTarget(): boolean {
  const config = getRuntimeConfig();
  if (config.executionMode === "android_standalone") {
    return false;
  }
  return Boolean(getResolvedApiBase(config));
}

export function getApiBaseOrThrow(): string {
  const config = getRuntimeConfig();
  const apiBase = getResolvedApiBase(config);
  if (!apiBase) {
    if (config.executionMode === "android_standalone") {
      throw new Error("Android 독립 실행형 엔진은 아직 앱 내부 로컬 데이터 계층으로 재구성 중입니다.");
    }
    throw new Error("설정에서 실행 모드와 연결 대상을 먼저 확인해주세요.");
  }
  return apiBase;
}
