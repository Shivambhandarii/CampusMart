// Keep runtime diagnostics independent of exception text and configuration.
export type StartupStage =
  | "INIT_02"
  | "INIT_03"
  | "INIT_05"
  | "INIT_06"
  | "INIT_07"
  | "INIT_08"
  | "INIT_09"
  | "INIT_10"
  | "INIT_11"
  | "INIT_12"
  | "INIT_13";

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
    case "INIT_07":
      return "INIT_07";
    case "INIT_08":
      return "INIT_08";
    case "INIT_09":
      return "INIT_09";
    case "INIT_10":
      return "INIT_10";
    case "INIT_11":
      return "INIT_11";
    case "INIT_12":
      return "INIT_12";
    case "INIT_13":
      return "INIT_13";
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
      if (current() === app) throw new StartupFailure("INIT_08");
    }
    stale = undefined;
  }
  return async function withOwnedApp<T>(
    create: () => A,
    build: (app: A) => T,
  ): Promise<T> {
    if (retired) throw new StartupFailure("INIT_08");
    if (stale) {
      const owned = stale;
      try {
        if (current() !== owned) throw new StartupFailure("INIT_08");
        await cleanup(owned);
      } catch {
        rememberFailure(owned);
        throw new StartupFailure("INIT_08");
      }
    }
    // Lookup and synchronous creation must remain in the same event-loop turn.
    const app = startup("INIT_08", () => {
      if (current() !== undefined) throw new StartupFailure("INIT_08");
      return create();
    });
    try {
      if (current() !== app) throw new StartupFailure("INIT_08");
      const result = await build(app);
      if (current() !== app) throw new StartupFailure("INIT_08");
      return result;
    } catch (failure) {
      try {
        await cleanup(app);
      } catch {
        rememberFailure(app);
      }
      throw new StartupFailure(startupStage(failure) ?? "INIT_08");
    }
  };
}

// Accept one deployment wrapper around a complete JSON object. Never use
// shell expansion, read a path, or forward parser exceptions to the caller.
function decodeIdentity(input: string): unknown {
  const invalid = () => new Error("Invalid startup input");
  function decode(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      throw invalid();
    }
  }

  let raw = input.trim().replace(/^FIREBASE_SERVICE_ACCOUNT_JSON\s*=\s*/, "");
  if (raw.startsWith("'") && raw.endsWith("'")) {
    raw = raw.slice(1, -1).trim();
  }
  if (raw.startsWith('"') && raw.endsWith('"')) {
    const inner = raw.slice(1, -1).trim();
    // A dotenv-style pair around a literal object differs from a JSON string.
    if (
      (/^\{\s*"/.test(inner) && inner.endsWith("}")) ||
      /^[A-Za-z0-9+/= \t\r\n]+$/.test(inner)
    ) {
      raw = inner;
    } else {
      const value = decode(raw);
      if (typeof value !== "string") throw invalid();
      raw = value.trim();
    }
  }

  // Base64 transports can wrap at 64 or 76 columns. Require a canonical
  // round trip, allowing ASCII line wrapping and optional trailing padding.
  const compact = raw.replace(/[ \t\r\n]/g, "");
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    const bytes = Buffer.from(compact, "base64");
    const encoded = bytes.toString("base64");
    if (encoded !== compact && encoded.replace(/=+$/, "") !== compact)
      throw invalid();
    try {
      raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    } catch {
      throw invalid();
    }
    // Existing deployments can encode a JSON string containing the object.
    if (raw.startsWith('"')) {
      const value = decode(raw);
      if (typeof value !== "string") throw invalid();
      raw = value.trim();
    }
  }

  // Some tools escape the inner quotes without adding an outer string.
  if (/^\{(?:\s|\\[nrt])*\\"/.test(raw) && raw.endsWith("}")) {
    const value = decode('"' + raw.replace(/[\t\r\n]/g, " ") + '"');
    if (typeof value !== "string") throw invalid();
    raw = value;
  }
  return decode(
    raw.replace(
      /("(?:private_key|privateKey)"\s*:\s*")([^"]*)(")/g,
      (_, start, value, end) => start + value.replace(/\r\n?|\n/g, "\\n") + end,
    ),
  );
}

export function parseIdentity(input: string, project: string) {
  const data = startup("INIT_10", () => decodeIdentity(input));
  const invalid = () => new StartupFailure("INIT_11");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid();

  // Google downloads and Admin SDK objects use different names. Only accept
  // one complete set of fields, never a mixture or a different identity type.
  const fields: Record<string, unknown> = Object.assign(
    Object.create(null),
    data,
  );
  if ("type" in fields && fields.type !== "service_account") throw invalid();
  const sdk =
    "projectId" in fields || "clientEmail" in fields || "privateKey" in fields;
  if (
    sdk &&
    ("project_id" in fields ||
      "client_email" in fields ||
      "private_key" in fields)
  )
    throw invalid();
  const projectId = sdk ? fields.projectId : fields.project_id;
  const clientEmail = sdk ? fields.clientEmail : fields.client_email;
  const privateKey = sdk ? fields.privateKey : fields.private_key;
  if (
    typeof projectId !== "string" ||
    typeof clientEmail !== "string" ||
    !clientEmail.trim() ||
    typeof privateKey !== "string" ||
    !privateKey.trim()
  )
    throw invalid();
  if (projectId !== project) throw new StartupFailure("INIT_12");
  // Windows single-line paste may collapse physical PEM line breaks into spaces.
  // Keep all non-whitespace bytes intact. The Admin SDK still validates the key.
  let pem = privateKey.replace(/\\r\\n|\\n|\r\n?/g, "\n").trim();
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
    clientEmail,
    privateKey: pem + "\n",
  };
}
