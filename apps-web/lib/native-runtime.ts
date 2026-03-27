import type { RuntimeConfig } from "@/lib/runtime-config";

export interface EmbeddedRuntimeSyncResult {
  backendConfigPath: string;
  restartRequired: boolean;
}

function hasTauriRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return Boolean((window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

export async function syncEmbeddedRuntimeConfig(
  config: RuntimeConfig,
): Promise<EmbeddedRuntimeSyncResult | null> {
  if (!hasTauriRuntime()) {
    return null;
  }

  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<EmbeddedRuntimeSyncResult>("sync_embedded_runtime_config", {
    payload: {
      openAiApiKey: config.openAiApiKey,
      embeddedBackendPort: config.embeddedBackendPort,
      enableDevAutoAuth: config.enableDevAutoAuth,
    },
  });
}
