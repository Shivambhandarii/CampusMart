import { initializeApp, getApps } from "firebase/app";
import {
  initializeAuth,
  inMemoryPersistence,
  connectAuthEmulator,
  getAuth,
} from "firebase/auth";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  getToken,
  type AppCheck,
} from "firebase/app-check";
const projectId = process.env.NEXT_PUBLIC_PROJECT_ID;
export const local = projectId === "demo-campusmart";
let check: AppCheck | undefined;
function init() {
  if (getApps().length) return getAuth();
  const app = initializeApp({
    projectId,
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_KEY,
    authDomain: process.env.NEXT_PUBLIC_AUTH_DOMAIN,
    appId: process.env.NEXT_PUBLIC_APP_ID,
  });
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  if (local)
    connectAuthEmulator(auth, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
  else
    check = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(
        process.env.NEXT_PUBLIC_APPCHECK_SITE_KEY!,
      ),
      isTokenAutoRefreshEnabled: true,
    });
  return auth;
}
export const auth = init();
export async function api(path: string, body?: unknown, csrf = "") {
  const headers: Record<string, string> = {};
  if (body) {
    headers["Content-Type"] = "application/json";
    headers["X-CM-CSRF"] = csrf;
  }
  if (check) headers["X-Firebase-AppCheck"] = (await getToken(check)).token;
  const r = await fetch(process.env.NEXT_PUBLIC_API + "/v1/" + path, {
    method: body ? "POST" : "GET",
    headers,
    credentials: "include",
    cache: "no-store",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && path === "me") return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.status === 204 ? null : r.json();
}
