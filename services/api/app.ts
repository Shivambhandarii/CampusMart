import {
  onceReady,
  parseIdentity,
  startup,
  ownedAppSlot,
  StartupFailure,
} from "./bootstrap.js";
import express from "express";
import { randomBytes, createHash } from "node:crypto";
import {
  cert,
  deleteApp,
  getApps,
  initializeApp,
  type App,
  type AppOptions,
} from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp, FieldValue } from "firebase-admin/firestore";
import { getAppCheck } from "firebase-admin/app-check";
import {
  canResume,
  eligibleEmail,
  instituteDomain,
} from "../../packages/domain/access.js";
import {
  exchange,
  profile,
  requestLink,
} from "../../packages/contracts/auth.js";

// Do not mutate process.env per request or depend on a previous request
// to populate the server's runtime options.
const hosted =
  process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production";
const env = process.env;
function required(k: string) {
  const val = env[k];
  if (!val) throw new Error("Invalid startup input");
  return val;
}
function readValidatedRuntime() {
  const local = !hosted && required("CM_MODE") === "emulator",
    projectId = hosted ? "campusmart-e130f" : required("FIREBASE_PROJECT_ID");
  const origin = hosted
      ? "https://campus-mart-omega-nine.vercel.app"
      : required("WEB_ORIGIN"),
    key = hosted
      ? process.env.NEXT_PUBLIC_FIREBASE_KEY
      : required("FIREBASE_WEB_KEY");
  if (!key) throw Error("Invalid startup input");
  const domain = local
    ? required("STUDENT_DOMAIN").toLowerCase()
    : instituteDomain;
  if (new URL(origin).origin !== origin) throw Error("Invalid configuration");
  if (local) {
    if (
      projectId !== "demo-campusmart" ||
      origin !== "http://localhost:3000" ||
      env.NODE_ENV === "production"
    )
      throw Error("Local configuration required");
    env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
    env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
  } else if (
    (!hosted && env.CM_MODE !== "live") ||
    !origin.startsWith("https://") ||
    projectId !== "campusmart-e130f" ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    env.FIRESTORE_EMULATOR_HOST
  )
    throw Error("Unsafe live configuration");
  return { projectId, runtime: { local, origin, key, domain } };
}

// Keep option construction separate from environment guards and app ownership.
// Stage codes are server-only. Do not log input values or SDK exceptions.
function firebaseOptions(projectId: string, local: boolean): AppOptions {
  const options: AppOptions = { projectId };
  if (!local) {
    const secret = env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (env.VERCEL && !secret?.trim()) throw new StartupFailure("INIT_09");
    if (secret) {
      const identity = parseIdentity(secret, projectId);
      options.credential = startup("INIT_13", () => cert(identity));
    }
  }
  return options;
}

function initializeServices(firebaseApp: App, local: boolean) {
  const { db, campus } = startup("INIT_03", () => {
    const db = getFirestore(firebaseApp);
    return { db, campus: db.collection("campuses").doc("iitr") };
  });
  const auth = startup("INIT_05", () => getAuth(firebaseApp));
  const appCheck = local
    ? undefined
    : startup("INIT_06", () => getAppCheck(firebaseApp));
  return Object.freeze({ db, campus, auth, appCheck });
}

const appName = "campusmart-api";
const withOwnedApp = ownedAppSlot<App>(
  () => getApps().find((app) => app.name === appName),
  deleteApp,
);

export const getBackend = onceReady(async () => {
  const { projectId, runtime } = startup("INIT_07", readValidatedRuntime);
  // Preserve each fixed stage. onceReady maps unclassified errors to INIT_02.
  const options = firebaseOptions(projectId, runtime.local);
  return withOwnedApp(
    () => initializeApp(options, appName),
    (firebaseApp) =>
      createExpressApp(runtime, initializeServices(firebaseApp, runtime.local)),
  );
});

function createExpressApp(
  {
    local,
    origin,
    key,
    domain,
  }: ReturnType<typeof readValidatedRuntime>["runtime"],
  { db, campus, auth, appCheck }: ReturnType<typeof initializeServices>,
) {
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const token = () => randomBytes(32).toString("hex");
  const allowed = (email: string) => eligibleEmail(email, domain);
  const cookie = local ? "cm-dev" : "__Host-cm";
  const options = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: !local,
    path: "/",
  };
  const app = express();
  app.disable("x-powered-by");
  app.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store").vary("Origin");
    const sameOriginRead =
      req.method === "GET" &&
      !req.headers.origin &&
      req.get("Sec-Fetch-Site") === "same-origin";
    if (!sameOriginRead && req.headers.origin !== origin)
      return res.sendStatus(403);
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers":
        "Content-Type,X-CM-CSRF,X-Firebase-AppCheck",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    });
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method === "POST" && !req.is("application/json"))
      return res.sendStatus(415);
    if (!local) {
      try {
        if (!appCheck) return res.sendStatus(403);
        await appCheck.verifyToken(req.get("X-Firebase-AppCheck") || "");
      } catch {
        return res.sendStatus(403);
      }
    }
    next();
  });
  app.use(express.json({ limit: "12kb" }));
  app.post("/v1/link", async (req, res) => {
    const data = requestLink.parse(req.body);
    if (allowed(data.email)) {
      const ref = campus
        .collection("counters")
        .doc(hash("resend:" + data.email));
      const send = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.get("windowEnd")?.toMillis() > Date.now()) return false;
        tx.set(ref, {
          scope: "resend",
          windowEnd: Timestamp.fromMillis(Date.now() + 60000),
        });
        return true;
      });
      if (send) {
        const base = local
          ? "http://127.0.0.1:9099/identitytoolkit.googleapis.com"
          : "https://identitytoolkit.googleapis.com";
        const result = await fetch(
          base + "/v1/accounts:sendOobCode?key=" + encodeURIComponent(key),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              requestType: "EMAIL_SIGNIN",
              email: data.email,
              continueUrl: origin + "/",
              canHandleCodeInApp: true,
            }),
          },
        );
        if (!result.ok) {
          console.error("DELIVERY_FAILED");
          await ref.delete();
          return res.status(503).json({ error: "Sign-in email unavailable" });
        }
      }
    }
    return res.status(202).json({ accepted: true });
  });
  app.post("/v1/session", async (req, res) => {
    const { idToken } = exchange.parse(req.body);
    const user = await auth.verifyIdToken(idToken, true).catch(() => null);
    if (
      !user ||
      !user.email_verified ||
      !user.email ||
      !allowed(user.email) ||
      user.auth_time * 1000 < Date.now() - 300000 ||
      user.firebase.sign_in_provider !== "password"
    )
      return res.sendStatus(403);
    const member = campus.collection("members").doc(user.uid);
    const raw = token(),
      sid = hash(raw),
      now = Timestamp.now(),
      ttl = 12 * 3600000;
    const success = await db.runTransaction(async (tx) => {
      const m = await tx.get(member);
      if (m.exists && m.get("status") !== "active") return false;
      if (!m.exists)
        tx.create(member, {
          status: "active",
          approvalRef: "verified-institute-domain",
          verifiedAt: now,
          sessionVersion: 1,
          createdAt: now,
          updatedAt: now,
        });
      tx.create(campus.collection("sessions").doc(sid), {
        uid: user.uid,
        version: m.get("sessionVersion") ?? 1,
        kind: "student",
        authAt: Timestamp.fromMillis(user.auth_time * 1000),
        expiresAt: Timestamp.fromMillis(now.toMillis() + ttl),
        createdAt: now,
        updatedAt: now,
      });
      return true;
    });
    if (!success) return res.sendStatus(403);
    res
      .cookie(cookie, raw, { ...options, maxAge: ttl })
      .status(204)
      .end();
  });
  app.use("/v1", async (req, res, next) => {
    const raw = req.headers.cookie
      ?.split("; ")
      .find((s) => s.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return res.sendStatus(401);
    const ref = campus.collection("sessions").doc(hash(raw)),
      s = (await ref.get()).data();
    if (!s || s.kind !== "student") return res.sendStatus(401);
    const member = campus.collection("members").doc(s.uid),
      m = (await member.get()).data();
    const now = Date.now();
    if (
      !m ||
      !canResume(
        {
          status: m.status,
          sessionVersion: m.sessionVersion,
        },
        {
          version: s.version,
          expiresAt: s.expiresAt.toMillis(),
          revokedAt: s.revokedAt?.toMillis(),
        },
        now,
      )
    )
      return res.sendStatus(401);
    const u = await auth.getUser(s.uid);
    if (
      !u.emailVerified ||
      !u.email ||
      !allowed(u.email) ||
      u.disabled ||
      Date.parse(u.tokensValidAfterTime || "") > s.authAt.toMillis()
    )
      return res.sendStatus(401);
    const csrf = hash("csrf:" + raw);
    if (req.method !== "GET" && req.get("X-CM-CSRF") !== csrf)
      return res.sendStatus(403);
    res.locals = { csrf, ref, member, uid: s.uid, version: s.version };
    next();
  });
  app.get("/v1/me", async (_, res) => {
    const snap = await campus.collection("profiles").doc(res.locals.uid).get();
    res.json({
      displayName: snap.get("displayName") ?? null,
      csrf: res.locals.csrf,
    });
  });
  app.post("/v1/profile", async (req, res) => {
    const { accepted, ...info } = profile.parse(req.body);
    const { member, ref, uid, version } = res.locals;
    const done = await db.runTransaction(async (tx) => {
      const [m, s] = await tx.getAll(member, ref);
      if (
        m.get("sessionVersion") !== version ||
        m.get("status") !== "active" ||
        !s.exists ||
        s.get("revokedAt") ||
        s.get("expiresAt").toMillis() <= Date.now()
      )
        return false;
      const now = FieldValue.serverTimestamp();
      tx.set(campus.collection("profiles").doc(uid), {
        ...info,
        createdAt: now,
        updatedAt: now,
      });
      tx.update(member, {
        consentAt: now,
        policyVersion: "pilot-v1",
        updatedAt: now,
      });
      return true;
    });
    res.status(done ? 204 : 403).end();
  });
  app.post("/v1/logout", async (_, res) => {
    await res.locals.ref.delete();
    res.clearCookie(cookie, options).status(204).end();
  });
  app.use(((err, req, res, next) => {
    const invalid = err?.name === "ZodError" || err?.status === 400;
    if (!invalid) console.error("REQUEST_FAILED");
    res.sendStatus(invalid ? 400 : 500);
  }) as express.ErrorRequestHandler);
  return app;
}
