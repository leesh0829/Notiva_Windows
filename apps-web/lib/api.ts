import { beginRuntimeRequest } from "@/lib/update-admission";
import type {
  AuthCredentials,
  AuthTokenResponse,
  AuthUser,
  DashboardView,
  FolderListResponse,
  QAHistoryResponse,
  QAResponse,
  Recording,
  RecordingListResponse,
  RecordingUsageResponse,
  SortOrder,
  SummaryResponse,
  TranscriptResponse,
  TranscriptSegment,
} from "@/lib/types";
import { getApiBaseOrThrow, getRuntimeConfig } from "@/lib/runtime-config";

const TOKEN_STORAGE_KEY = "meeting_ai_access_token";
const AUTH_REQUIRED_CODE = "AUTH_REQUIRED";

type AuthError = Error & { code?: string };

export function getStoredToken(): string {
  const { devJwt } = getRuntimeConfig();
  if (typeof window === "undefined") {
    return devJwt;
  }
  return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? devJwt;
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function hasStoredToken(): boolean {
  return Boolean(getStoredToken());
}

function authRequiredError(message = "Login required"): AuthError {
  const err = new Error(message) as AuthError;
  err.code = AUTH_REQUIRED_CODE;
  return err;
}

export function isAuthRequiredError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === AUTH_REQUIRED_CODE
  );
}

async function readErrorMessage(response: Response): Promise<string> {
  const text = (await response.text()).trim();
  if (!text) return `HTTP ${response.status}`;
  try {
    const parsed = JSON.parse(text) as { detail?: string };
    if (parsed.detail?.trim()) return parsed.detail;
  } catch {
    // Keep raw text when body is not JSON.
  }
  return text;
}

async function ensureToken(): Promise<string> {
  const apiBase = getApiBaseOrThrow();
  const { devUserId, enableDevAutoAuth, executionMode } = getRuntimeConfig();
  const existing = getStoredToken();
  if (existing) return existing;

  if (executionMode === "android_standalone") {
    throw new Error("Android 독립 실행형 인증/데이터 계층은 앱 내부 모듈로 재구성 중입니다.");
  }

  if (!enableDevAutoAuth) {
    throw authRequiredError();
  }

  const response = await runtimeFetch(`${apiBase}/auth/dev-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: devUserId }),
  });
  if (!response.ok) {
    throw authRequiredError("Failed to bootstrap dev token");
  }
  const payload = (await response.json()) as { access_token: string };
  setStoredToken(payload.access_token);
  return payload.access_token;
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const apiBase = getApiBaseOrThrow();
  const token = await ensureToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return runtimeFetch(`${apiBase}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authedFetch(path, init);
  if (!response.ok) {
    if (response.status === 401) {
      clearStoredToken();
      throw authRequiredError(await readErrorMessage(response));
    }
    throw new Error(await readErrorMessage(response));
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

async function requestBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const response = await authedFetch(path, init);
  if (!response.ok) {
    if (response.status === 401) {
      clearStoredToken();
      throw authRequiredError(await readErrorMessage(response));
    }
    throw new Error(await readErrorMessage(response));
  }
  return response.blob();
}

export async function register(payload: AuthCredentials): Promise<AuthTokenResponse> {
  const apiBase = getApiBaseOrThrow();
  const response = await runtimeFetch(`${apiBase}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  const data = (await response.json()) as AuthTokenResponse;
  setStoredToken(data.access_token);
  return data;
}

export async function login(payload: AuthCredentials): Promise<AuthTokenResponse> {
  const apiBase = getApiBaseOrThrow();
  const response = await runtimeFetch(`${apiBase}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  const data = (await response.json()) as AuthTokenResponse;
  setStoredToken(data.access_token);
  return data;
}

export function logout(): void {
  clearStoredToken();
}

export async function getMe(): Promise<AuthUser> {
  return request<AuthUser>("/auth/me");
}

export async function listRecordings(limit = 50): Promise<RecordingListResponse> {
  return request<RecordingListResponse>(`/recordings?limit=${limit}`);
}

export async function listRecordingsWithOptions(options: {
  limit?: number;
  offset?: number;
  q?: string;
  sort?: SortOrder;
  view?: DashboardView;
  folder?: string;
}): Promise<RecordingListResponse> {
  const params = new URLSearchParams();
  params.set("limit", String(options.limit ?? 50));
  params.set("offset", String(options.offset ?? 0));
  if (options.q?.trim()) {
    params.set("q", options.q.trim());
  }
  params.set("sort", options.sort ?? "newest");
  params.set("view", options.view ?? "all");
  if (options.folder?.trim()) {
    params.set("folder", options.folder.trim());
  }
  return request<RecordingListResponse>(`/recordings?${params.toString()}`);
}

export async function listFolders(): Promise<FolderListResponse> {
  return request<FolderListResponse>("/recordings/folders");
}

export async function getUsage(): Promise<RecordingUsageResponse> {
  return request<RecordingUsageResponse>("/recordings/usage");
}

export async function createRecording(payload: {
  file: File;
  title?: string;
  source?: "upload" | "web_record";
  noteMd?: string;
  folderName?: string;
}): Promise<Recording> {
  const formData = new FormData();
  formData.append("file", payload.file);
  if (payload.title) {
    formData.append("title", payload.title);
  }
  if (payload.noteMd) {
    formData.append("note_md", payload.noteMd);
  }
  if (payload.folderName) {
    formData.append("folder_name", payload.folderName);
  }
  formData.append("source", payload.source ?? "upload");

  return request<Recording>("/recordings", {
    method: "POST",
    body: formData,
  });
}

export async function getRecording(id: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}`);
}

export async function getRecordingAudioBlob(id: string): Promise<Blob> {
  return requestBlob(`/recordings/${id}/audio`);
}

export async function deleteRecordingAudio(id: string): Promise<void> {
  await request<unknown>(`/recordings/${id}/audio`, {
    method: "DELETE",
  });
}

export async function getTranscript(id: string): Promise<TranscriptResponse> {
  return request<TranscriptResponse>(`/recordings/${id}/transcript`);
}

export async function updateTranscriptSegments(
  id: string,
  segments: TranscriptSegment[],
): Promise<TranscriptResponse> {
  return request<TranscriptResponse>(`/recordings/${id}/segments`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ segments }),
  });
}

export async function getSummary(id: string): Promise<SummaryResponse> {
  return request<SummaryResponse>(`/recordings/${id}/summary`);
}

export async function askQuestion(id: string, question: string): Promise<QAResponse> {
  return request<QAResponse>(`/recordings/${id}/qa`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question }),
  });
}

export async function getQaMessages(id: string): Promise<QAHistoryResponse> {
  return request<QAHistoryResponse>(`/recordings/${id}/qa/messages`);
}

export async function updateRecordingTitle(id: string, title: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title }),
  });
}

export async function updateRecordingFavorite(id: string, isFavorite: boolean): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/favorite`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ is_favorite: isFavorite }),
  });
}

export async function updateRecordingFolder(id: string, folderName: string | null): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/folder`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ folder_name: folderName }),
  });
}

export async function updateRecordingNote(id: string, noteMd: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/note`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ note_md: noteMd }),
  });
}

export async function deleteRecording(id: string): Promise<void> {
  await request<unknown>(`/recordings/${id}`, {
    method: "DELETE",
  });
}

export async function restoreRecording(id: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/restore`, {
    method: "POST",
  });
}

export async function retryRecordingAnalysis(id: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/retry`, {
    method: "POST",
  });
}

export async function regenerateRecordingSummary(id: string): Promise<Recording> {
  return request<Recording>(`/recordings/${id}/summary/regenerate`, {
    method: "POST",
  });
}

export async function purgeRecording(id: string): Promise<void> {
  await request<unknown>(`/recordings/${id}/purge`, {
    method: "DELETE",
  });
}

async function runtimeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const finish = beginRuntimeRequest();
  try { return await fetch(input, init); }
  finally { finish(); }
}
