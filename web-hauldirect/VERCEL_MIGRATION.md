# HaulDirect Vercel migration

Scope: web application only; unchanged native iOS app, Firebase project, Firestore data and rules. Base revision 34b59aaf1c5b523ffe6aa1dd8cc15f99c59ec019. Existing Rork hosting remains untouched.

## Preview (do not configure production yet)
- Vercel project: rork-hauldirect, Root Directory: web-hauldirect.
- Framework: TanStack Start; framework config is in vercel.json. The existing Vite build command uses Nitro for server routes and SSR. Do not override output directory with dist.
- bun install --frozen-lockfile
- bun run build (Vercel auto-detects the deployment preset).
- Local build: NITRO_PRESET=vercel bun run build; then node scripts/verify-vercel-build.mjs (no credentials). Unit checks: bunx vitest run; bunx tsc --noEmit.

## Connect HaulDirect (only after the demo preview works)
- In Vercel project Settings > Environment Variables, enter FIREBASE_SERVICE_ACCOUNT (JSON service account for hauldirect-16e5a only; Secret), FIREBASE_WEB_API_KEY (HaulDirect web API key), HD_OPERATOR_EMAILS (comma separated existing approved operator addresses). The backend rejects accounts for any other project. Never paste private keys into chat or GitHub.
- Use a protected, isolated testing environment or an explicitly approved narrow read-only production-data verification; never give an untrusted preview a production service credential. A Firebase project-specific service account must have the necessary Firestore, Firebase Auth administration (for the existing driver management feature), and object permissions on the HaulDirect bucket. Do not grant unrelated projects access.
- Keep existing Firestore and Storage client rules closed. Google OAuth authorizes server-side access; object keys remain identical; no public URLs/ACLs are introduced.
- Optional: RESEND_API_KEY, INVOICE_FROM_EMAIL, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER. Direct load notifications now use the existing Resend integration rather than Rork; absent email settings still save the lead in Firestore, with emailed=false. No real messages in migration testing.
- Allowlist the actual deployed domain in Firebase Authentication settings if needed. Existing user accounts should not be recreated.

## Production cutover gates
1. Inventory Cloudflare R2 bucket hauldirect-files. New Firebase Storage is empty as of setup. If objects exist, copy them byte-for-byte with same object names and MIME types to the private new bucket; verify counts and checksums. Do not delete the source or switch production until verified. No file migration has been performed.
2. Verify sign-in, owner/driver authorization, request and fleet reads, BOL/POD and photo upload/download in a safe test environment, invoice & card URLs, and existing data access. Vercel imposes request/response size limits; normal client image compression is retained, but test actual device images and large-file handling before promotion.
3. Confirm production settings and deploy reviewed commit; only change native iOS API URL after web migration is verified. The existing native API still points at Rork; native app unaffected by this branch.
4. Do not run old live test scripts blindly: they default to Rork, create and delete test records and may require a real service account. Verify their target and use isolated data explicitly before running.

No database or bucket writes were made in the local verification. No credentials were used. The preview without credentials intentionally stays in demo mode.
