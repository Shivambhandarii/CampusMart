import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { cert } from "firebase-admin/app";
import {
  parseIdentity,
  startup,
  StartupFailure,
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
