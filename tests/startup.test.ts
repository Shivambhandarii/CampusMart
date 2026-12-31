import { test } from "node:test";
import assert from "node:assert/strict";
import {
  onceReady,
  startup,
  StartupFailure,
  startupStage,
  ownedAppSlot,
} from "../services/api/bootstrap.js";

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const marker = "synthetic-marker";
function safeFailure(error: unknown, code: string) {
  return (
    error instanceof StartupFailure &&
    error.message === code &&
    startupStage(error) === code &&
    !error.stack?.includes(marker) &&
    !("cause" in error) &&
    !JSON.stringify(error).includes(marker)
  );
}

test("concurrent requests share one initialization and reuse the result", async () => {
  let attempts = 0;
  const get = onceReady(async () => ({ attempt: ++attempts }));
  const values = await Promise.all(Array.from({ length: 20 }, () => get()));
  assert.equal(attempts, 1);
  assert.ok(values.every((value) => value === values[0]));
  assert.equal(await get(), values[0]);
  assert.equal(attempts, 1);
});

test("failure cooldown doubles to 30s, never extends on reads and allows one retry", async () => {
  let time = 0,
    attempts = 0;
  const get = onceReady(
    async () => {
      if (++attempts <= 7) throw new StartupFailure("INIT_05");
      return attempts;
    },
    () => time,
  );
  for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
    const before = attempts;
    const results = await Promise.allSettled(Array.from({ length: 20 }, get));
    assert.ok(
      results.every(
        (r) => r.status === "rejected" && safeFailure(r.reason, "INIT_05"),
      ),
    );
    assert.equal(attempts, before + 1);
    time += delay - 1;
    await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_05"));
    assert.equal(attempts, before + 1);
    time++;
  }
  assert.ok(
    (await Promise.all(Array.from({ length: 20 }, get))).every((v) => v === 8),
  );
  time += 60_000;
  assert.equal(await get(), 8);
});

test("concurrent failures wait for cleanup before starting the cooldown", async () => {
  let app: object | undefined,
    time = 0,
    attempts = 0;
  const started = barrier(),
    release = barrier();
  const run = ownedAppSlot(
    () => app,
    async () => {
      started.resolve();
      await release.promise;
      app = undefined;
    },
  );
  const get = onceReady(
    () =>
      run(
        () => (app = { id: ++attempts }),
        () => {
          if (attempts === 1) throw new StartupFailure("INIT_03");
          return true;
        },
      ),
    () => time,
  );
  const first = get();
  await started.promise;
  time = 10000;
  assert.equal(get(), first);
  release.resolve();
  await assert.rejects(first, (e: unknown) => safeFailure(e, "INIT_03"));
  await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_03"));
  assert.equal(attempts, 1);
  time += 1000;
  assert.equal(await get(), true);
  assert.equal(attempts, 2);
});

test("independent loaders never adopt or dispose an already registered app", async () => {
  let app: object | undefined,
    creates = 0,
    disposals = 0;
  const loader = () =>
    ownedAppSlot(
      () => app,
      async () => {
        disposals++;
      },
    );
  const create = () => (app = { id: ++creates });
  const first = await loader()(create, (a) => a);
  await assert.rejects(
    loader()(create, (a) => a),
    (e: unknown) => safeFailure(e, "INIT_08"),
  );
  assert.equal(app, first);
  assert.equal(creates, 1);
  assert.equal(disposals, 0);
});

test("creation errors never dispose an app registered by another loader", async () => {
  let app: object | undefined,
    disposals = 0;
  const run = ownedAppSlot(
    () => app,
    async () => {
      disposals++;
    },
  );
  await assert.rejects(
    run(
      () => {
        app = {};
        throw new Error(marker);
      },
      () => true,
    ),
    (e: unknown) => safeFailure(e, "INIT_08"),
  );
  assert.equal(disposals, 0);
});

test("replacement while building cannot be returned or deleted", async () => {
  let app: object | undefined,
    disposals = 0;
  const foreign = {};
  const run = ownedAppSlot(
    () => app,
    async () => {
      disposals++;
    },
  );
  await assert.rejects(
    run(
      () => (app = {}),
      async () => {
        app = foreign;
        return true;
      },
    ),
    (e: unknown) => safeFailure(e, "INIT_08"),
  );
  assert.equal(app, foreign);
  assert.equal(disposals, 0);
});

for (const code of [
  "INIT_02",
  "INIT_03",
  "INIT_05",
  "INIT_06",
  "INIT_07",
  "INIT_08",
  "INIT_09",
  "INIT_10",
  "INIT_11",
  "INIT_12",
  "INIT_13",
] as const) {
  test(code + " discards exception text and properties", () => {
    assert.throws(
      () =>
        startup(code, () => {
          throw Object.assign(new Error(marker), { code: marker });
        }),
      (err: unknown) => safeFailure(err, code),
    );
  });
}

test("unexpected throws and forged codes cannot reach diagnostic output", async () => {
  const fake = Object.assign(new StartupFailure("INIT_02"), { stage: marker });
  for (const error of [fake, new Error(marker), marker, { stage: marker }]) {
    assert.equal(startupStage(error), undefined);
    const get = onceReady(async () => {
      throw error;
    });
    await assert.rejects(get(), (err: unknown) => safeFailure(err, "INIT_02"));
  }
});

test("cleanup failure retries only the owned app and never publishes partial services", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  let app: object | undefined,
    time = 0,
    creates = 0,
    disposals = 0;
  const run = ownedAppSlot(
    () => app,
    async (owned) => {
      assert.equal(owned, app);
      if (++disposals <= 2) throw new Error(marker);
      app = undefined;
    },
  );
  const get = onceReady(
    () =>
      run(
        () => (app = { id: ++creates }),
        () => {
          if (creates === 1) throw new StartupFailure("INIT_06");
          return "ready";
        },
      ),
    () => time,
  );
  await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_06"));
  time += 1000;
  await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_08"));
  assert.equal(creates, 1);
  time += 2000;
  assert.equal(await get(), "ready");
  assert.equal(disposals, 3);
  assert.equal(creates, 2);
  assert.equal(log.mock.calls.length, 2);
  assert.ok(
    log.mock.calls.every(
      (c) =>
        c.arguments.length === 1 && c.arguments[0] === "APP_CLEANUP_FAILED",
    ),
  );
});

test("failed cleanup cannot later delete a same-name replacement", async (t) => {
  t.mock.method(console, "error", () => {});
  let app: object | undefined,
    disposals = 0;
  const run = ownedAppSlot(
    () => app,
    async () => {
      disposals++;
      throw Error(marker);
    },
  );
  const create = () => (app = {});
  await assert.rejects(
    run(create, () => {
      throw Error(marker);
    }),
    StartupFailure,
  );
  const foreign = (app = {});
  await assert.rejects(
    run(create, () => true),
    StartupFailure,
  );
  assert.equal(disposals, 1);
  assert.equal(app, foreign);
});

test("Admin SDK unregisters before a service rejects deletion; retire only this loader", async (t) => {
  const { getApps, initializeApp, deleteApp } =
    await import("firebase-admin/app");
  const name = "demo-owned-cleanup";
  const log = t.mock.method(console, "error", () => {});
  const current = () => getApps().find((app) => app.name === name);
  const create = () =>
    initializeApp(
      {
        projectId: "demo-campusmart",
        credential: {
          async getAccessToken() {
            throw new Error("offline");
          },
        },
      },
      name,
    );
  const started = barrier(),
    release = barrier();
  let creates = 0,
    deletes = 0;
  const run = ownedAppSlot(current, async (app) => {
    deletes++;
    await deleteApp(app);
  });
  const attempt = () =>
    run(
      () => {
        creates++;
        return create();
      },
      (app) => {
        // Test-only seam in the installed Admin SDK. Production uses public APIs.
        const fixture = app as typeof app & {
          getOrInitService(
            name: string,
            init: () => { delete(): Promise<void> },
          ): unknown;
        };
        fixture.getOrInitService("synthetic-service", () => ({
          async delete() {
            started.resolve();
            await release.promise;
            throw new Error(marker);
          },
        }));
        throw new StartupFailure("INIT_05");
      },
    );
  const done = assert.rejects(attempt(), (e: unknown) =>
    safeFailure(e, "INIT_05"),
  );
  await Promise.race([
    started.promise,
    done.then(() => {
      throw Error("SDK cleanup hook did not run");
    }),
  ]);
  assert.ok(current() === undefined);
  const other = create();
  try {
    release.resolve();
    await done;
    await assert.rejects(attempt(), StartupFailure);
    assert.ok(current() === other);
  } finally {
    if (current() === other) await deleteApp(other);
  }
  // The name is free again. Reusing it would hide a failed disposal.
  await assert.rejects(attempt(), StartupFailure);
  assert.equal(creates, 1);
  assert.equal(deletes, 1);
  assert.ok(
    log.mock.calls.length === 1 &&
      log.mock.calls[0].arguments.length === 1 &&
      log.mock.calls[0].arguments[0] === "APP_CLEANUP_FAILED",
  );
});

for (const state of ["empty", "unreadable"]) {
  test(
    "failed cleanup stops retries with " + state + " registry",
    async (t) => {
      const log = t.mock.method(console, "error", () => {});
      let app: object | undefined,
        time = 0,
        creates = 0,
        unavailable = false;
      const run = ownedAppSlot(
        () => {
          if (unavailable) throw new Error(marker);
          return app;
        },
        async () => {
          app = undefined;
          unavailable = state === "unreadable";
          throw new Error(marker);
        },
      );
      const get = onceReady(
        () =>
          run(
            () => (app = { id: ++creates }),
            () => {
              throw new StartupFailure("INIT_03");
            },
          ),
        () => time,
      );
      await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_03"));
      unavailable = false;
      for (const delay of [1000, 2000, 60000]) {
        time += delay;
        await assert.rejects(get(), (e: unknown) => safeFailure(e, "INIT_08"));
      }
      assert.equal(creates, 1);
      assert.ok(
        log.mock.calls.length === 1 &&
          log.mock.calls[0].arguments.length === 1 &&
          log.mock.calls[0].arguments[0] === "APP_CLEANUP_FAILED",
      );
    },
  );
}
