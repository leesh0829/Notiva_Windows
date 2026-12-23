const blockers = new Map<symbol, string>();
let reserved = false;
export function setUpdateBlocker(key: symbol, message: string | null) {
  if (message) blockers.set(key, message); else blockers.delete(key);
}
export function reserveUpdate() {
  if (reserved) throw new Error("업데이트 준비 중입니다.");
  if (blockers.size) throw new Error([...blockers.values()][0]);
  reserved = true;
  return () => { reserved = false; };
}
export function beginRuntimeRequest() {
  if (reserved) throw new Error("업데이트 준비 중입니다. 잠시 기다려 주세요.");
  const key = Symbol();
  blockers.set(key, "진행 중인 요청이 끝난 뒤 업데이트해 주세요.");
  return () => { blockers.delete(key); };
}

/** The UI and tests share this exact installer admission/failure sequence. */
export async function runPreparedUpdate(operations: {
  download: () => Promise<void>;
  reserve: () => () => void;
  onReserved: () => void;
  prepare: () => Promise<void>;
  install: () => Promise<void>;
  recover: () => Promise<void>;
}) {
  await operations.download();
  const release = operations.reserve();
  let preparationAttempted = false;
  try {
    operations.onReserved();
    preparationAttempted = true;
    await operations.prepare();
    await operations.install();
  } catch (error) {
    if (preparationAttempted) await operations.recover();
    throw error;
  } finally { release(); }
}
