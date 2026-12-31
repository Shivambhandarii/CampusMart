// Run only as an isolated child of auth-flow.test.ts. No inherited credentials,
// outbound connections, persistent accounts, or browser sessions.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import http from "node:http";
import net from "node:net";

const scenario = process.argv[2];
if (process.env.CAMPUSMART_TEST !== "offline") process.exit(1);
let attempts = 0;
net.Socket.prototype.connect = globalThis.fetch = () => {
  attempts++;
  throw Error();
};
const diagnostics = [];
console.error = (...args) => {
  diagnostics.push(
    args.length === 1 && /^INIT_0[278]$/.test(args[0]) ? args[0] : "unexpected",
  );
};

async function request(route, method, origin) {
  const socket = new net.Socket();
  const req = new http.IncomingMessage(socket);
  const res = new http.ServerResponse(req);
  try {
    req.method = method;
    req.url = "/api/v1/me";
    req.query = { action: "me" };
    req.headers = origin ? { origin } : { "sec-fetch-site": "same-origin" };
    req.push(null);
    res.status = (n) => {
      res.statusCode = n;
      return res;
    };
    res.json = (body) => res.end(JSON.stringify(body));
    const body = await new Promise((resolve, reject) => {
      res.end = (buf) => {
        resolve(String(buf ?? ""));
        return res;
      };
      route(req, res).catch(reject);
    });
    assert.equal(res.getHeader("set-cookie"), undefined);
    if (res.statusCode === 503)
      assert.ok(body === JSON.stringify({ error: "Registration unavailable" }));
    return res.statusCode;
  } finally {
    socket.destroy();
  }
}

async function check() {
  const { initializeApp, getApps } = await import("firebase-admin/app");
  const projectId = "campusmart-e130f";
  const origin = "https://campus-mart-omega-nine.vercel.app";
  const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString();
  const json = JSON.stringify({
    projectId,
    privateKey,
    clientEmail: "offline@example.invalid",
  });
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON =
    scenario === "invalid" ? "{}" : '"' + json + '"';
  if (scenario === "unsafe")
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
  const other =
    scenario === "collision"
      ? initializeApp(
          {
            projectId: "demo-campusmart",
            credential: {
              async getAccessToken() {
                throw Error();
              },
            },
          },
          "campusmart-api",
        )
      : undefined;
  const { default: route } =
    await import("../../apps/web/pages/api/v1/[action].ts");
  const first = await request(route, "OPTIONS", origin);
  if (scenario === "wrapped") {
    assert.equal(first, 204);
    // Missing App Check must still block a same-origin mobile session read.
    assert.equal(await request(route, "GET"), 403);
    assert.equal(
      await request(route, "OPTIONS", "https://elsewhere.invalid"),
      403,
    );
    assert.equal(diagnostics.length, 0);
  } else {
    assert.equal(first, 503);
    assert.equal(await request(route, "GET"), 503);
    const expected = {
      invalid: "INIT_02",
      unsafe: "INIT_07",
      collision: "INIT_08",
    }[scenario];
    assert.deepEqual(diagnostics, [expected, expected]);
    assert.equal(getApps().length, other ? 1 : 0);
    if (other) assert.ok(getApps()[0] === other);
  }
  assert.equal(attempts, 0);
}
try {
  await check();
  process.stdout.write("STARTUP_OK");
} catch {
  process.exitCode = 1;
}
