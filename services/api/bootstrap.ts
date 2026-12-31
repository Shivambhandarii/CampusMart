// Keep runtime diagnostics independent of exception text and configuration.
export type StartupStage = "INIT_02" | "INIT_03" | "INIT_05" | "INIT_06";

export class StartupFailure extends Error {
  constructor(readonly stage: StartupStage) {
    super(stage);
    this.name = "StartupFailure";
  }
}

export function startup<T>(stage: StartupStage, run: () => T): T {
  try {
    return run();
  } catch {
    throw new StartupFailure(stage);
  }
}

// Never forward an arbitrary error object, code or input to logs.
export function startupStage(error: unknown): StartupStage | undefined {
  if (!(error instanceof StartupFailure)) return undefined;
  switch (error.stage) {
    case "INIT_02":
      return "INIT_02";
    case "INIT_03":
      return "INIT_03";
    case "INIT_05":
      return "INIT_05";
    case "INIT_06":
      return "INIT_06";
    default:
      return undefined;
  }
}

// Shared per loader. No background retries or retained exception objects.
export function onceReady<T>(
  initialize: () => Promise<T>,
  now: () => number = () => performance.now(),
): () => Promise<T> {
  let pending: Promise<T> | undefined;
  let retryAt = 0;
  let delay = 1000;
  let lastStage: StartupStage | undefined;
  return () => {
    if (pending) return pending;
    if (lastStage && now() < retryAt) {
      return Promise.reject(new StartupFailure(lastStage));
    }
    pending = Promise.resolve()
      .then(initialize)
      .catch((error: unknown) => {
        lastStage = startupStage(error) ?? "INIT_02";
        retryAt = now() + delay;
        delay = Math.min(delay * 2, 30_000);
        pending = undefined;
        throw new StartupFailure(lastStage);
      });
    return pending;
  };
}

// One slot per loader. The Admin SDK can return an existing app for a
// duplicate name and resolves deletion by name. Check identity before deleting.
export function ownedAppSlot<A extends object>(
  current: () => A | undefined,
  dispose: (app: A) => Promise<void>,
) {
  let stale: A | undefined;
  // deleteApp can unregister the app before a service rejects teardown.
  // There is no safe public disposal retry once the registration is gone.
  // Retire this loader until restart rather than leak one app per retry.
  let retired = false;
  function rememberFailure(app: A) {
    let stillOwned = false;
    try {
      stillOwned = current() === app;
    } catch {
      // An unreadable registry cannot establish ownership either.
    }
    stale = stillOwned ? app : undefined;
    retired = !stillOwned;
    console.error("APP_CLEANUP_FAILED");
  }
  async function cleanup(app: A) {
    if (current() === app) {
      await dispose(app);
      if (current() === app) throw new StartupFailure("INIT_02");
    }
    stale = undefined;
  }
  return async function withOwnedApp<T>(
    create: () => A,
    build: (app: A) => T,
  ): Promise<T> {
    if (retired) throw new StartupFailure("INIT_02");
    if (stale) {
      const owned = stale;
      try {
        if (current() !== owned) throw new StartupFailure("INIT_02");
        await cleanup(owned);
      } catch {
        rememberFailure(owned);
        throw new StartupFailure("INIT_02");
      }
    }
    // Lookup and synchronous creation must remain in the same event-loop turn.
    const app = startup("INIT_02", () => {
      if (current() !== undefined) throw new StartupFailure("INIT_02");
      return create();
    });
    try {
      if (current() !== app) throw new StartupFailure("INIT_02");
      const result = await build(app);
      if (current() !== app) throw new StartupFailure("INIT_02");
      return result;
    } catch (failure) {
      try {
        await cleanup(app);
      } catch {
        rememberFailure(app);
      }
      throw new StartupFailure(startupStage(failure) ?? "INIT_02");
    }
  };
}

// Accept raw JSON and a single extra layer of quoting from deployment tools.
// Repair literal line breaks only inside the PEM field. Never change its payload.
export function parseIdentity(input: string, project: string) {
  const invalid = () => new Error("Invalid startup input");
  function decode(raw: string): unknown {
    const text = raw.trim();
    const normalized = text.replace(
      /("private_key"\s*:\s*")([^"]*)(")/g,
      (_, start, value, end) => start + value.replace(/\r\n?|\n/g, "\\n") + end,
    );
    try {
      return JSON.parse(normalized);
    } catch {
      throw invalid();
    }
  }
  // Accept a complete dotenv assignment or a single base64 JSON document.
  // Do not evaluate shell syntax or interpolate environment references.
  let raw = input.trim().replace(/^FIREBASE_SERVICE_ACCOUNT_JSON\s*=\s*/, "");
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    const bytes = Buffer.from(raw, "base64");
    if (bytes.toString("base64").replace(/=+$/, "") !== raw.replace(/=+$/, ""))
      throw invalid();
    raw = bytes.toString("utf8").trim();
  }
  if (raw.startsWith('{\\"') && raw.endsWith("}")) {
    raw = decode('"' + raw + '"') as string;
  }
  let data = decode(
    raw.startsWith("'") && raw.endsWith("'") ? raw.slice(1, -1) : raw,
  );
  if (typeof data === "string") data = decode(data);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid();
  const { project_id, client_email, private_key } = data as Record<
    string,
    unknown
  >;
  if (
    project_id !== project ||
    typeof client_email !== "string" ||
    !client_email.trim() ||
    typeof private_key !== "string" ||
    !private_key.trim()
  )
    throw invalid();
  // Windows single-line paste may collapse physical PEM line breaks into spaces.
  // Keep all non-whitespace bytes intact. The Admin SDK still validates the key.
  let pem = private_key.replace(/\\r\\n|\\n|\r\n?/g, "\n").trim();
  const block =
    /^-----BEGIN PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----$/.exec(
      pem,
    );
  if (block) {
    const body = block[1].replace(/\s/g, "");
    const lines = body.match(/.{1,64}/g);
    if (!lines) throw invalid();
    pem = [
      "-----BEGIN PRIVATE KEY-----",
      ...lines,
      "-----END PRIVATE KEY-----",
    ].join("\n");
  }
  return {
    projectId: project,
    clientEmail: client_email,
    privateKey: pem + "\n",
  };
}
