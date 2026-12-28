// Server environment variables are provided at runtime by Vercel.
declare namespace NodeJS {
  interface ProcessEnv {
    FIREBASE_SERVICE_ACCOUNT?: string;
    FIREBASE_WEB_API_KEY?: string;
    HD_OPERATOR_EMAILS?: string;
  }
}
