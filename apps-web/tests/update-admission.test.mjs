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

function updateOperations(failure) {
  const calls = [];
  const fail = (name) => { calls.push(name); if (failure === name) throw new Error(name); };
  return { calls, operations: {
    download: async () => fail("download"),
    reserve: () => { fail("reserve"); const release = admission.reserveUpdate(); return () => { calls.push("release"); release(); }; },
    onReserved: () => fail("modal"),
    prepare: async () => fail("prepare"),
    install: async () => fail("install"),
    recover: async () => fail("recover"),
  }};
}
test("production orchestration downloads, reserves, prepares, installs, then releases", async () => {
  const {calls, operations} = updateOperations();
  await admission.runPreparedUpdate(operations);
  assert.deepEqual(calls, ["download", "reserve", "modal", "prepare", "install", "release"]);
  admission.reserveUpdate()();
});
for (const [failure, expected] of [
  ["download", ["download"]],
  ["reserve", ["download", "reserve"]],
  ["modal", ["download", "reserve", "modal", "release"]],
  ["prepare", ["download", "reserve", "modal", "prepare", "recover", "release"]],
  ["install", ["download", "reserve", "modal", "prepare", "install", "recover", "release"]],
]) {
  test(`production orchestration cleans up ${failure} refusal without unsafe install`, async () => {
    const {calls, operations} = updateOperations(failure);
    await assert.rejects(admission.runPreparedUpdate(operations), new RegExp(failure));
    assert.deepEqual(calls, expected);
    admission.reserveUpdate()(); // No leaked reservation after any rejection.
  });
}
test("real dirty admission refusal never invokes native prepare or recovery", async () => {
  const owner = Symbol(); admission.setUpdateBlocker(owner, "unsaved");
  const {calls, operations} = updateOperations();
  try {
    await assert.rejects(admission.runPreparedUpdate(operations), /unsaved/);
    assert.deepEqual(calls, ["download", "reserve"]);
  } finally { admission.setUpdateBlocker(owner, null); }
  admission.reserveUpdate()();
});
test("failed recovery also releases admission", async () => {
  const {calls, operations} = updateOperations("prepare");
  operations.recover = async () => { calls.push("recover"); throw new Error("recovery failed"); };
  await assert.rejects(admission.runPreparedUpdate(operations), /recovery failed/);
  assert.deepEqual(calls, ["download", "reserve", "modal", "prepare", "recover", "release"]);
  admission.reserveUpdate()();
});
