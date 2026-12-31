import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibleEmail, canResume } from "../packages/domain/access.js";
import { profile, exchange } from "../packages/contracts/auth.js";
test("exact institute domain and reviewed invitation", () => {
  const list = new Set(["a@campus.test", "a@campus.test.evil"]);
  assert(eligibleEmail(" A@campus.test ", "campus.test", list));
  assert(!eligibleEmail("a@campus.test.evil", "campus.test", list));
  assert(!eligibleEmail("b@campus.test", "campus.test", list));
});
test("expiry, revocation and suspension fail closed", () => {
  const m = { status: "active", eligibleUntil: 200, sessionVersion: 2 },
    s = { version: 2, expiresAt: 180 };
  assert(canResume(m, s, 120));
  assert(!canResume(m, s, 180));
  assert(!canResume({ ...m, status: "suspended" }, s, 120));
  assert(!canResume({ ...m, eligibleUntil: 120 }, s, 120));
  assert(!canResume(m, { ...s, version: 1 }, 120));
  assert(!canResume(m, { ...s, revokedAt: 100 }, 120));
});
test("no roles, identity overrides or unaccepted terms", () => {
  const data = {
    displayName: "Aditi",
    year: 2,
    department: "",
    accepted: true,
  };
  assert(profile.safeParse(data).success);
  assert(!profile.safeParse({ ...data, role: "admin" }).success);
  assert(!profile.safeParse({ ...data, accepted: false }).success);
  assert(
    !exchange.safeParse({ idToken: "x".repeat(20), uid: "other" }).success,
  );
});
