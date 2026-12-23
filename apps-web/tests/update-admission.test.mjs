import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile(new URL("../lib/update-admission-core.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const admission = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
test("unsaved owner blocks installation until saved/unmounted", () => {
  const owner = Symbol(); admission.setUpdateBlocker(owner, "save memo");
  assert.throws(() => admission.reserveUpdate(), /save memo/);
  admission.setUpdateBlocker(owner, null);
  const release = admission.reserveUpdate();
  assert.throws(() => admission.beginRuntimeRequest());
  assert.throws(() => admission.reserveUpdate());
  release();
});
test("in-flight work blocks installation and reservation blocks new requests", () => {
  const finishA = admission.beginRuntimeRequest(); const finishB = admission.beginRuntimeRequest();
  assert.throws(() => admission.reserveUpdate()); finishA();
  assert.throws(() => admission.reserveUpdate()); finishB();
  const release = admission.reserveUpdate(); assert.throws(() => admission.beginRuntimeRequest()); release();
  admission.beginRuntimeRequest()();
});
