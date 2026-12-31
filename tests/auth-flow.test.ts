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

test("hosted email sign-in startup uses the Admin SDK and fails closed", () => {
  const fixture = fileURLToPath(
    new URL("./fixtures/hosted-startup.mjs", import.meta.url),
  );
  for (const scenario of [
    "wrapped",
    "missing",
    "syntax",
    "invalid",
    "mismatch",
    "sdk",
    "unsafe",
    "collision",
  ]) {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", fixture, scenario],
      {
        env: {
          NODE_ENV: "production",
          VERCEL: "1",
          VERCEL_ENV: "production",
          NEXT_PUBLIC_FIREBASE_KEY: "fixture",
          NEXT_PUBLIC_APPCHECK_SITE_KEY: "fixture",
          TSX_DISABLE_CACHE: "1",
          CAMPUSMART_TEST: "offline",
        },
        timeout: 15000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    assert.ok(
      result.status === 0 && result.stdout === "STARTUP_OK",
      "Offline hosted startup failed for " + scenario,
    );
  }
});
