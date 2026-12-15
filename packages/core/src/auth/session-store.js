import { createRequire } from 'node:module';

/**
 * express-session is an OPTIONAL peer dependency: it is loaded when a store or
 * the middleware is actually built, never at import time (audit D03).
 * The session store itself is `createSessionStoreAsync` (auth/async-admin.js); the synchronous one was removed in 0.1.579.
 */
export function loadExpressSession() {
  try {
    return createRequire(import.meta.url)('express-session');
  } catch (err) {
    throw new Error(`express-session is not installed (npm install express-session): ${err?.message ?? err}`, { cause: err });
  }
}
