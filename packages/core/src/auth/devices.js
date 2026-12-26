import { createHash, randomBytes } from 'node:crypto';

/**
 * Remembers which browsers a user has signed in from, so a sign-in from a browser never seen before can be reported
 * to the account owner (the quickest sign that a password was stolen).
 *
 * A browser is recognised by a long random value in the `das_device` cookie, not by its address or user-agent
 * (both change too often and would cause a notice at every network change). Only the SHA-256 of that value is stored.
 * The first browser ever seen for an account is registered silently: a new account must not start with a warning.
 */
export const DEVICE_COOKIE = 'das_device';
export const DEVICE_COOKIE_MAX_AGE_MS = 400 * 24 * 3600 * 1000; // the longest a browser keeps a cookie

export const hashDevice = (value) => createHash('sha256').update(String(value)).digest('hex');
export const newDeviceId = () => randomBytes(24).toString('base64url');

/** "Chrome on Windows" from a user-agent string: enough for a human to recognise their own device. */
export function describeAgent(ua = '') {
  const s = String(ua);
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : null;
  const os = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad|iOS/.test(s) ? 'iOS' : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : null;
  return browser && os ? `${browser} / ${os}` : browser ?? os ?? '?';
}
