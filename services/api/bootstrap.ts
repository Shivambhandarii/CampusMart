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
  const raw = input.trim();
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
  return {
    projectId: project,
    clientEmail: client_email,
    privateKey: private_key.replace(/\\r\\n|\\n|\r\n?/g, "\n").trim() + "\n",
  };
}
