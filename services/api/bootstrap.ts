// Keep runtime diagnostics independent of exception text and configuration.
export class StartupFailure extends Error {
  constructor(readonly stage: "INIT_02" | "INIT_03") {
    super(stage);
  }
}

export function startup<T>(stage: StartupFailure["stage"], run: () => T): T {
  try {
    return run();
  } catch {
    throw new StartupFailure(stage);
  }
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
