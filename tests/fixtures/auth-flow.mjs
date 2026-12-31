// Launched by auth-flow.test.ts with a synthetic environment. All HTTP is in memory.
import assert from "node:assert/strict";
import http from "node:http";
import { registerHooks } from "node:module";
import net from "node:net";
import { count, email } from "./firebase.mjs";

const origin = "http://localhost:3000";
let requests = 0,
  attempts = 0,
  deliveries = 0;
net.Socket.prototype.connect = () => {
  attempts++;
  throw Error();
};
globalThis.fetch = async (url, options) => {
  assert.equal(
    url,
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=fixture",
  );
  assert.equal(options.method, "POST");
  assert.deepEqual(JSON.parse(options.body), {
    email,
    requestType: "EMAIL_SIGNIN",
    continueUrl: origin + "/",
    canHandleCodeInApp: true,
  });
  deliveries++;
  return { ok: true };
};
registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("firebase-admin/"))
      return {
        url: new URL("./firebase.mjs", import.meta.url).href,
        shortCircuit: true,
      };
    return next(id, context);
  },
});

async function flow() {
  // Enter through the same Next.js adapter as the site, using only local mode.
  assert.ok(
    process.env.NODE_ENV === "test" &&
      process.env.CM_MODE === "emulator" &&
      !process.env.VERCEL,
  );
  const { default: route } =
    await import("../../apps/web/pages/api/v1/[action].ts");
  async function run(path, status, body, cookie, csrf, source = origin) {
    requests++;
    const socket = new net.Socket();
    const req = new http.IncomingMessage(socket);
    const res = new http.ServerResponse(req);
    try {
      req.url = "/api/v1/" + path;
      req.query = { action: path };
      req.method = body ? "POST" : "GET";
      req.headers = { origin: source };
      if (cookie) req.headers.cookie = cookie;
      if (csrf) req.headers["x-cm-csrf"] = csrf;
      if (body) {
        const raw = Buffer.from(JSON.stringify(body));
        req.headers["content-type"] = "application/json";
        req.headers["content-length"] = String(raw.length);
        req.push(raw);
      }
      req.push(null);
      const raw = await new Promise((resolve, reject) => {
        res.end = (buf) => {
          resolve(String(buf ?? ""));
          return res;
        };
        route(req, res).catch(reject);
      });
      assert.equal(res.statusCode, status);
      assert.equal(res.getHeader("cache-control"), "no-store");
      const header = res.getHeader("set-cookie")?.toString();
      if (path === "session" && status === 204) {
        assert.ok(
          header?.includes("HttpOnly") && header.includes("SameSite=Lax"),
        );
      } else if (path === "logout" && status === 204) {
        assert.ok(header?.startsWith("cm-dev=;"));
      } else {
        assert.equal(header, undefined);
      }
      return {
        cookie: header?.split(";")[0],
        json: status === 200 ? JSON.parse(raw) : null,
      };
    } finally {
      socket.destroy();
    }
  }

  await run("me", 401);
  await run("link", 403, { email }, null, null, "https://other.test");
  await run("link", 202, { email: email + ".invalid" });
  assert.equal(deliveries, 0);
  await run("link", 202, { email });
  await run("link", 202, { email });
  assert.equal(deliveries, 1);
  for (const idToken of [
    "synthetic-bad",
    "synthetic-unverified",
    "synthetic-external",
    "synthetic-old",
  ]) {
    await run("session", 403, { idToken });
  }
  assert.equal(count("members"), 0);
  assert.equal(count("sessions"), 0);
  const one = await run("session", 204, { idToken: "synthetic-first" });
  const user = await run("me", 200, null, one.cookie);
  assert.equal(user.json.displayName, null);
  const profile = {
    displayName: "Test Student",
    department: "",
    year: 2,
    accepted: true,
  };
  await run("profile", 403, profile, one.cookie);
  assert.equal(count("profiles"), 0);
  await run("profile", 204, profile, one.cookie, user.json.csrf);
  await run("logout", 403, {}, one.cookie);
  await run("logout", 204, {}, one.cookie, user.json.csrf);
  await run("me", 401, null, one.cookie);
  const two = await run("session", 204, { idToken: "synthetic-second" });
  assert.ok(two.cookie !== one.cookie);
  const again = await run("me", 200, null, two.cookie);
  assert.equal(again.json.displayName, profile.displayName);
  await run("logout", 403, {}, two.cookie, user.json.csrf);
  await run("logout", 204, {}, two.cookie, again.json.csrf);
  await run("me", 401, null, two.cookie);
  assert.equal(count("members"), 1);
  assert.equal(count("sessions"), 0);
  assert.equal(attempts, 0);
}

// Failures identify the request number without serializing any inputs.
try {
  await flow();
  process.stdout.write("FLOW_OK");
} catch {
  process.exitCode = 10 + requests;
}
