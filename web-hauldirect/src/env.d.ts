// The Worker's bindings from wrangler.jsonc. Server code reads them with `import { env } from "cloudflare:workers"`.
declare namespace Cloudflare {
  interface Env {
    ASSETS: Fetcher;
    FILES?: R2Bucket;
    // Project envs (rork env). Absent until connected; the app runs in demo mode without them.
    FIREBASE_SERVICE_ACCOUNT?: string; // secret: service account JSON for hauldirect-16e5a
    FIREBASE_WEB_API_KEY?: string; // public Firebase web API key, used by operator sign-in
    HD_OPERATOR_EMAILS?: string; // comma-separated emails allowed into the operator dashboard
  }
}
