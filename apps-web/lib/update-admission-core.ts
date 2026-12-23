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
