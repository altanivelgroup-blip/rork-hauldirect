import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";

import type { PublicConfig } from "@/lib/transport-request";

// Browser-only Firebase Auth for the operator dashboard (Email/Password). Firestore is never opened from the
// browser: the dashboard reads requests through the server with the signed-in operator's ID token.

let authPromise: Promise<Auth> | null = null;
const BROWSER_APP_NAME = "hauldirect-tab-session";

export function getOperatorAuth(firebase: NonNullable<PublicConfig["firebase"]>): Promise<Auth> {
  authPromise ??= (async () => {
    const [{ initializeApp, getApps }, { initializeAuth, browserSessionPersistence, inMemoryPersistence }] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    // A new named app deliberately does not restore the old cross-tab localStorage identity.
    // Session persistence survives refresh in this tab without replacing another tab's account.
    const prior = getApps().find(app => app.name === BROWSER_APP_NAME);
    const app: FirebaseApp = prior ?? initializeApp(firebase, BROWSER_APP_NAME);
    return initializeAuth(app, { persistence: [browserSessionPersistence, inMemoryPersistence] });
  })().catch(error => { authPromise = null; throw error; });
  return authPromise;
}

export function authErrorMessage(error: unknown, who: "operator" | "driver" = "operator"): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return `That email and password don't match a HaulDirect ${who} account.`;
    case "auth/too-many-requests":
      return "Too many attempts. Wait a minute, then try again.";
    case "auth/network-request-failed":
      return "No connection. Check your network and try again.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in isn't enabled in the HaulDirect Firebase project yet.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
      return "The Firebase web API key for HaulDirect isn't valid.";
    default:
      return "Sign-in failed. Try again.";
  }
}
