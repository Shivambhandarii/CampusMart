import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("offline API: email link, signup, profile, logout, returning login and replay rejection", () => {
  // Isolate test-only imports, network guards and runtime options from the parent.
  const fixture = fileURLToPath(
    new URL("./fixtures/auth-flow.mjs", import.meta.url),
  );
  const result = spawnSync(process.execPath, ["--import", "tsx", fixture], {
    env: {
      NODE_ENV: "test",
      CM_MODE: "emulator",
      FIREBASE_PROJECT_ID: "demo-campusmart",
      WEB_ORIGIN: "http://localhost:3000",
      STUDENT_DOMAIN: "campus.test",
      FIREBASE_WEB_KEY: "fixture",
      TSX_DISABLE_CACHE: "1",
    },
    timeout: 15000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  // Do not forward exception text, request contents or session artifacts.
  assert.ok(
    result.status === 0 && result.stdout === "FLOW_OK",
    "Offline authentication regression failed (exit " +
      (result.status ?? "timeout or launch error") +
      ")",
  );
});
