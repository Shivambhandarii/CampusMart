import type { NextApiRequest, NextApiResponse } from "next";
export const config = { api: { bodyParser: false, externalResolver: true } };
export default async function route(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const action = req.query.action;
  if (
    typeof action !== "string" ||
    !["me", "link", "session", "profile", "logout"].includes(action)
  )
    return res.status(404).end();
  if (process.env.VERCEL) {
    if (
      process.env.VERCEL_ENV !== "production" ||
      !process.env.NEXT_PUBLIC_FIREBASE_KEY ||
      !process.env.NEXT_PUBLIC_APPCHECK_SITE_KEY
    )
      return res.status(503).json({ error: "Registration unavailable" });
    if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
      console.error(
        "CampusMart: FIREBASE_SERVICE_ACCOUNT_JSON missing in production",
      );
      return res.status(503).json({ error: "Registration unavailable" });
    }
    process.env.CM_MODE = "live";
    process.env.WEB_ORIGIN = "https://campus-mart-omega-nine.vercel.app";
    process.env.FIREBASE_PROJECT_ID = "campusmart-e130f";
    process.env.FIREBASE_WEB_KEY = process.env.NEXT_PUBLIC_FIREBASE_KEY;
  } else if (
    process.env.CM_MODE !== "emulator" ||
    process.env.NODE_ENV === "production"
  ) {
    return res.status(503).end();
  }
  try {
    const { app } = await import("../../../../../services/api/app");
    req.url = "/v1/" + action;
    app(req, res);
  } catch {
    console.error(
      "CampusMart: backend initialization failed. Check the service account JSON and project ID.",
    );
    if (!res.headersSent)
      res.status(500).json({ error: "Registration unavailable" });
  }
}
