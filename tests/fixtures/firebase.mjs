// In-memory Admin test double for the sequential HTTP flow. No SDK or network.
let app;
export const getApps = () => (app ? [app] : []);
export function initializeApp(options, name) {
  if (app || options.projectId !== "demo-campusmart") throw Error();
  return (app = { name });
}
export async function deleteApp(owned) {
  if (app !== owned) throw Error();
  app = undefined;
}
export function cert() {
  throw Error();
}
export function getAppCheck() {
  throw Error();
}

export const email = "student@campus.test";
export const getAuth = () => ({
  async verifyIdToken(token, checkRevoked) {
    if (
      checkRevoked !== true ||
      ![
        "synthetic-first",
        "synthetic-second",
        "synthetic-unverified",
        "synthetic-external",
        "synthetic-old",
      ].includes(token)
    )
      throw Error();
    return {
      email_verified: token !== "synthetic-unverified",
      email: token === "synthetic-external" ? email + ".invalid" : email,
      uid: "synthetic-student",
      auth_time:
        Math.floor(Date.now() / 1000) - (token === "synthetic-old" ? 600 : 0),
      firebase: { sign_in_provider: "password" },
    };
  },
  async getUser(uid) {
    if (uid !== "synthetic-student") throw Error();
    return {
      emailVerified: true,
      email,
      disabled: false,
      tokensValidAfterTime: new Date(0).toISOString(),
    };
  },
});

export const Timestamp = {
  fromMillis: (value) => ({ toMillis: () => value }),
  now: () => Timestamp.fromMillis(Date.now()),
};
export const FieldValue = { serverTimestamp: () => Timestamp.now() };
const data = new Map();
export const count = (name) =>
  [...data.keys()].filter((path) =>
    path.startsWith("campuses/iitr/" + name + "/"),
  ).length;

function collection(prefix) {
  return {
    doc(id) {
      const path = prefix + "/" + id;
      return {
        path,
        collection: (name) => collection(path + "/" + name),
        async get() {
          const value = data.get(path);
          return {
            exists: value !== undefined,
            get: (k) => value?.[k],
            data: () => value,
          };
        },
        async delete() {
          data.delete(path);
        },
      };
    },
  };
}
const transaction = {
  get: (ref) => ref.get(),
  getAll: (...refs) => Promise.all(refs.map((ref) => ref.get())),
  set: (ref, value) => data.set(ref.path, value),
  create(ref, value) {
    if (data.has(ref.path)) throw Error();
    data.set(ref.path, value);
  },
  update(ref, value) {
    if (!data.has(ref.path)) throw Error();
    data.set(ref.path, { ...data.get(ref.path), ...value });
  },
};
export const getFirestore = () => ({
  collection,
  runTransaction: (callback) => callback(transaction),
});
