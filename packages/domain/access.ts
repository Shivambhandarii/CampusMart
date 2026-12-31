export function eligibleEmail(value: string, domain: string) {
  const email = value.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+$/.test(email) && email.split("@")[1] === domain;
}
export function canResume(
  member:
    | { status: string; eligibleUntil: number; sessionVersion: number }
    | undefined,
  session:
    { version: number; expiresAt: number; revokedAt?: number } | undefined,
  now: number,
) {
  return (
    !!member &&
    !!session &&
    member.status === "active" &&
    member.eligibleUntil > now &&
    session.expiresAt > now &&
    session.revokedAt == null &&
    member.sessionVersion === session.version
  );
}
