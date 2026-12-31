import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { cert } from "firebase-admin/app";
import {
  parseIdentity,
  startup,
  StartupFailure,
  startupStage,
} from "../services/api/bootstrap.js";

const project = "demo-campusmart";
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const fixture = {
  project_id: project,
  client_email: "local@example.invalid",
  private_key: pem,
};
const raw = JSON.stringify(fixture);
test("synthetic startup inputs preserve the same identity across deployment quoting", () => {
  for (const text of [
    raw,
    JSON.stringify(raw),
    JSON.stringify(raw).slice(1, -1),
    Buffer.from(raw).toString("base64"),
    "FIREBASE_SERVICE_ACCOUNT_JSON=" + raw,
    raw.replaceAll("\\n", " "),
    raw.replaceAll("\\n", "\r\n"),
    "'" + raw + "'",
    "\uFEFF" + raw,
    raw.replaceAll("\\n", "\n"),
    raw.replaceAll("\\n", "\\\\n"),
    raw.replaceAll("\\n", "\\\\r\\\\n"),
  ]) {
    const id = parseIdentity(text, project);
    assert.ok(id.privateKey === pem);
    cert(id);
  }
});

test("SDK names and deployment wrappers preserve the exact synthetic identity", () => {
  const sdk = JSON.stringify({
    projectId: project,
    clientEmail: fixture.client_email,
    privateKey: pem,
  });
  const wrapped = Buffer.from(raw)
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\r\n");
  const pretty = JSON.stringify(
    { ...fixture, type: "service_account" },
    null,
    2,
  );
  for (const input of [
    sdk,
    sdk.replaceAll("\\n", "\r\n"),
    '"' + raw + '"',
    'FIREBASE_SERVICE_ACCOUNT_JSON="' + pretty + '"',
    pretty.replaceAll('"', '\\"'),
    JSON.stringify(pretty).slice(1, -1),
    wrapped,
    "'" + wrapped + "'",
    JSON.stringify(wrapped),
    '"' + wrapped + '"',
    "'" + JSON.stringify(raw) + "'",
    Buffer.from(JSON.stringify(raw)).toString("base64"),
  ]) {
    const id = parseIdentity(input, project);
    assert.ok(
      id.projectId === project &&
        id.clientEmail === fixture.client_email &&
        id.privateKey === pem,
    );
    cert(id);
  }
});

test("ambiguous, incomplete and cross-project inputs fail without leaking input", () => {
  const sdk = {
    projectId: project,
    clientEmail: fixture.client_email,
    privateKey: pem,
  };
  for (const input of [
    JSON.stringify({ ...fixture, projectId: "another" }),
    JSON.stringify({ ...fixture, clientEmail: "unexpected@example.invalid" }),
    JSON.stringify({ ...fixture, privateKey: "invalid" }),
    JSON.stringify({ ...fixture, type: "authorized_user" }),
    JSON.stringify({ ...sdk, projectId: "another" }),
    JSON.stringify({ ...sdk, privateKey: undefined }),
    JSON.stringify({ ...sdk, project_id: "another" }),
    '"' + raw,
    raw + " extra",
    Buffer.from(raw).toString("base64") + "!",
    JSON.stringify(JSON.stringify(raw)),
  ]) {
    assert.throws(
      () => parseIdentity(input, project),
      (e: unknown) =>
        e instanceof StartupFailure &&
        ["INIT_10", "INIT_11", "INIT_12"].includes(startupStage(e) ?? "") &&
        e.message === e.stage &&
        !("cause" in e),
    );
  }
});
test("malformed inputs and wrong projects fail closed", () => {
  for (const value of [
    "",
    "null",
    "{}",
    "[]",
    "{",
    JSON.stringify({ ...fixture, project_id: "another" }),
    JSON.stringify({ ...fixture, private_key: "invalid" }),
  ]) {
    assert.throws(() => cert(parseIdentity(value, project)));
  }
});
test("only static stage codes leave the startup boundary", () => {
  for (const code of ["INIT_02", "INIT_03"] as const) {
    assert.throws(
      () =>
        startup(code, () => {
          throw Error("test marker");
        }),
      (e) =>
        e instanceof StartupFailure &&
        e.message === code &&
        !e.stack?.includes("test marker"),
    );
  }
});
