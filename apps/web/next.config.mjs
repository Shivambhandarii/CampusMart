import path from "node:path";
import { fileURLToPath } from "node:url";
const hosted = process.env.VERCEL_ENV === "production";
// Public Enterprise site key for the CampusMart production domain.
const siteKey =
  process.env.NEXT_PUBLIC_APPCHECK_SITE_KEY ||
  "6Ld_c1UuAAAAAPqG5tvIizVvjBrL0ifIvWG-GvaG";
// Firebase web SDK identifier. Never inline the Admin SDK credential.
const webKey = process.env.NEXT_PUBLIC_FIREBASE_KEY?.trim();
const firebaseWebKey = /^AIza[\w-]{35}$/.test(webKey ?? "")
  ? webKey
  : "AIzaSyDDGtT1NgCHLrpwRGl7DV69f73Z-NH1k-0";
export default {
  poweredByHeader: false,
  experimental: { externalDir: true },
  outputFileTracingRoot: path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  ),
  serverExternalPackages: ["firebase-admin", "express"],
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".js", ".ts", ".tsx"],
    };
    return config;
  },
  env: hosted
    ? {
        NEXT_PUBLIC_APPCHECK_SITE_KEY: siteKey,
        NEXT_PUBLIC_API: "/api",
        NEXT_PUBLIC_PROJECT_ID: "campusmart-e130f",
        NEXT_PUBLIC_AUTH_DOMAIN: "campusmart-e130f.firebaseapp.com",
        NEXT_PUBLIC_APP_ID: "1:176760328078:web:d38fca47dbd70b07b41edf",
        NEXT_PUBLIC_FIREBASE_KEY: firebaseWebKey,
      }
    : {},
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
          },
        ],
      },
    ];
  },
};
