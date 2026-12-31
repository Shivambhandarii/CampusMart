"use client";
import { useEffect, useState } from "react";
import {
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
} from "firebase/auth";
const webConfigured = Boolean(
  process.env.NEXT_PUBLIC_API &&
  process.env.NEXT_PUBLIC_PROJECT_ID &&
  process.env.NEXT_PUBLIC_FIREBASE_KEY &&
  process.env.NEXT_PUBLIC_AUTH_DOMAIN &&
  process.env.NEXT_PUBLIC_APP_ID &&
  (process.env.NEXT_PUBLIC_PROJECT_ID === "demo-campusmart" ||
    process.env.NEXT_PUBLIC_APPCHECK_SITE_KEY),
);

type Step =
  | "loading"
  | "welcome"
  | "email"
  | "sent"
  | "verify"
  | "rules"
  | "profile"
  | "ready"
  | "review";
export default function Page() {
  const [configured, setConfigured] = useState(false);
  const [attempt, retry] = useState(0);
  const [step, set] = useState<Step>("loading"),
    [email, mail] = useState(""),
    [name, setName] = useState("");
  const [error, warn] = useState(""),
    [busy, working] = useState(false),
    [wait, tick] = useState(0);
  const [csrf, save] = useState(""),
    [link, remember] = useState("");
  async function resume() {
    const { api } = await import("./firebase");
    const me = await api("me");
    if (!me) {
      set("welcome");
      return;
    }
    save(me.csrf);
    setName(me.displayName || "");
    set(me.displayName ? "ready" : "rules");
  }
  useEffect(() => {
    let cancelled = false;
    async function start() {
      if (!webConfigured) throw new Error("Web configuration unavailable");
      if (process.env.NEXT_PUBLIC_API === "/api") {
        const status = await fetch("/api/v1/me", {
          method: "OPTIONS",
          cache: "no-store",
        });
        if (status.status !== 204) throw new Error("API unavailable");
      }
      const { auth } = await import("./firebase");
      if (cancelled) return;
      if (isSignInWithEmailLink(auth, location.href)) {
        remember(location.href);
        set("verify");
      } else await resume();
      setConfigured(true);
    }
    start().catch(() => {
      if (!cancelled) {
        setConfigured(false);
        set("welcome");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  useEffect(() => {
    if (wait) {
      const timer = setTimeout(() => tick(wait - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [wait]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    working(true);
    warn("");
    try {
      await task();
    } catch {
      warn("We couldn’t complete that step. Check your details and try again.");
    } finally {
      working(false);
    }
  }
  function send() {
    return run(async () => {
      const { api } = await import("./firebase");
      await api("link", { email });
      tick(60);
      set("sent");
    });
  }
  function verify() {
    return run(async () => {
      const { api, auth } = await import("./firebase");
      try {
        const result = await signInWithEmailLink(auth, email.trim(), link);
        await api("session", { idToken: await result.user.getIdToken() });
        await resume();
      } catch {
        set("review");
      } finally {
        history.replaceState({}, "", "/");
        remember("");
        await signOut(auth);
      }
    });
  }
  function logout() {
    return run(async () => {
      const { api } = await import("./firebase");
      await api("logout", {}, csrf);
      save("");
      mail("");
      setName("");
      set("welcome");
    });
  }
  const local = process.env.NEXT_PUBLIC_PROJECT_ID === "demo-campusmart";
  return (
    <>
      <header>
        <img
          src="/CampusMart-Logo.svg"
          alt="CampusMart"
          width="184"
          height="36"
        />
        <span>{local ? "Local preview" : "IIT Roorkee"}</span>
      </header>
      <main>
        <aside>
          <div className="intro">
            <span className="tag">IIT Roorkee</span>
            <h1>
              Good finds.
              <br />
              <em>Right on campus.</em>
            </h1>
            <p>
              Buy, sell or give things away with students across every year.
            </p>
          </div>
          <div
            className="art"
            role="img"
            aria-label="Two students exchanging textbooks on campus"
          />
        </aside>
        <section aria-live="polite">
          {step === "loading" && <p>Checking your session…</p>}
          {step === "welcome" && (
            <>
              <span className="tag">Student marketplace</span>
              <h2>Welcome to CampusMart</h2>
              <p>
                Find a bicycle, pass on a textbook or ask for something you
                need.
              </p>
              <ul>
                <li>Verified institute email</li>
                <li>Private buyer–seller chat</li>
                <li>Public campus pickup spots</li>
              </ul>
              {configured ? (
                <>
                  <button onClick={() => set("email")}>
                    Verify my account <span>→</span>
                  </button>
                  <small>Student self-registration · No password needed</small>
                </>
              ) : (
                <div className="note" role="status">
                  <strong>Sign-in is temporarily unavailable.</strong>
                  <p>
                    We couldn't connect to the sign-in service. Please try
                    again.
                  </p>
                  <button
                    onClick={() => {
                      set("loading");
                      retry((n) => n + 1);
                    }}
                  >
                    Try again
                  </button>
                </div>
              )}
            </>
          )}
          {(step === "email" || step === "verify") && (
            <>
              <span className="tag">Step 1 of 3</span>
              <h2>
                {step === "verify"
                  ? "Confirm your email"
                  : "Verify institute email"}
              </h2>
              <p>
                {step === "verify"
                  ? "Enter the address that received this link."
                  : "Use your IIT Roorkee student email. Your email stays private."}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (step === "verify") verify();
                  else send();
                }}
              >
                <label>
                  Institute email
                  <input
                    autoComplete="email"
                    required
                    type="email"
                    value={email}
                    onChange={(e) => mail(e.target.value)}
                    placeholder={
                      local ? "aditi@campus.test" : "yourname@iitr.ac.in"
                    }
                  />
                </label>
                <button disabled={busy}>
                  {step === "verify"
                    ? "Finish verification"
                    : "Send sign-in link"}
                </button>
              </form>
              <button
                className="text"
                onClick={() => {
                  history.replaceState({}, "", "/");
                  set("welcome");
                }}
              >
                Back to welcome
              </button>
            </>
          )}
          {step === "sent" && (
            <>
              <span className="tag">Verification pending</span>
              <h2>Check your inbox</h2>
              <p>
                If the address is eligible, a private sign-in link will arrive
                shortly. Open it to continue.
              </p>
              {local && (
                <div className="note">
                  Local preview uses the link printed in the Firebase emulator
                  terminal.
                </div>
              )}
              <button disabled={busy || wait > 0} onClick={send}>
                {wait ? "Resend in " + wait + "s" : "Resend link"}
              </button>
              <button className="text" onClick={() => set("email")}>
                Change email
              </button>
            </>
          )}
          {step === "review" && (
            <>
              <h2>We couldn’t verify access</h2>
              <p>
                The link may have expired or your eligibility may need review.
                Contact the pilot organizer if this continues.
              </p>
              <button onClick={() => set("email")}>Request a new link</button>
            </>
          )}
          {step === "rules" && (
            <>
              <span className="tag">Step 2 of 3</span>
              <h2>Community agreement</h2>
              <p>
                Only list items you own. Disclose defects, meet in public and
                inspect before paying. Never request an advance.
              </p>
              <p>
                Your display name and optional profile details are for campus
                members. Your email is used for access checks and stays private.
              </p>
              <button onClick={() => set("profile")}>
                Agree &amp; continue
              </button>
            </>
          )}
          {step === "profile" && (
            <>
              <span className="tag">Step 3 of 3</span>
              <h2>Your profile</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  run(async () => {
                    const { api } = await import("./firebase");
                    await api(
                      "profile",
                      {
                        displayName: data.get("name"),
                        department: data.get("department"),
                        year: Number(data.get("year")) || null,
                        accepted: true,
                      },
                      csrf,
                    );
                    await resume();
                  });
                }}
              >
                <label>
                  Display name
                  <input
                    required
                    minLength={2}
                    maxLength={48}
                    name="name"
                    placeholder="Aditi"
                  />
                </label>
                <label>
                  Department · optional
                  <input
                    name="department"
                    maxLength={60}
                    placeholder="Architecture"
                  />
                </label>
                <label>
                  Year · optional
                  <input name="year" type="number" min={1} max={8} />
                </label>
                <button disabled={busy}>Save profile</button>
              </form>
            </>
          )}
          {step === "ready" && (
            <>
              <span className="tag">Institute email verified</span>
              <h2>Welcome, {name}!</h2>
              <p>
                Your CampusMart account is ready. The marketplace will open in a
                later build.
              </p>
            </>
          )}
          {csrf && (
            <button disabled={busy} className="text" onClick={logout}>
              Sign out
            </button>
          )}
          {error && <p role="alert">{error}</p>}
          <details>
            <summary>Safety &amp; support</summary>
            <p>
              Keep your login link private. For access issues, contact the pilot
              organizer. Do not send an ID or password.
            </p>
          </details>
        </section>
      </main>
    </>
  );
}
