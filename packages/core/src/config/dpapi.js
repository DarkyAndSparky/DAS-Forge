import { execFileSync } from 'node:child_process';

/**
 * Windows DPAPI (the data-protection API of Windows): a secret protected for the current Windows user (or for the machine)
 * can only be opened by that user (or on that machine); a copy of the file on another computer or under another account
 * is useless. Node has no built-in access to DPAPI, so the system's own Windows PowerShell does the work
 * (`System.Security.Cryptography.ProtectedData`); nothing is installed. The secret goes through the standard input,
 * never through the command line (where any program could read it from the process list).
 *
 * The file holds the protected bytes as base64 (one line). Use it as `<NAME>_DPAPI_FILE` (see applyEnvOverrides).
 */

export const DPAPI_SCOPES = ['user', 'machine'];

const SCOPE_NAME = { user: 'CurrentUser', machine: 'LocalMachine' };
const HEAD = "$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Security; $in=[Console]::In.ReadToEnd();";

export class DpapiError extends Error {
  constructor(message, code, options) {
    super(message, options);
    this.name = 'DpapiError';
    this.code = code;
  }
}

function run(script, input, { platform, exec, timeoutMs }) {
  if (platform !== 'win32') throw new DpapiError('DPAPI exists on Windows only', 'DPAPI_UNAVAILABLE');
  try {
    return String(exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { input, encoding: 'utf8', windowsHide: true, timeout: timeoutMs, stdio: ['pipe', 'pipe', 'pipe'] })).trim();
  } catch (err) {
    const detail = String(err.stderr ?? '').trim().split('\n')[0] || err.message;
    throw new DpapiError(`DPAPI call failed: ${detail}`, 'DPAPI_FAILED', { cause: err });
  }
}

/**
 * Protects a text. Returns base64 of the protected bytes.
 * @param {string} plain
 * @param {{scope?: 'user'|'machine', platform?: string, exec?: Function, timeoutMs?: number}} [o]
 */
export function dpapiProtect(plain, { scope = 'user', platform = process.platform, exec = execFileSync, timeoutMs = 30_000 } = {}) {
  if (!DPAPI_SCOPES.includes(scope)) throw new DpapiError(`scope must be one of: ${DPAPI_SCOPES.join(', ')}`, 'DPAPI_SCOPE');
  const script = `${HEAD} $r=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($in),$null,[Security.Cryptography.DataProtectionScope]::${SCOPE_NAME[scope]}); [Console]::Out.Write([Convert]::ToBase64String($r))`;
  return run(script, plain, { platform, exec, timeoutMs });
}

/**
 * Opens a protected value. Returns the text; throws DpapiError (never with the value in the message).
 * @param {string} base64
 * @param {{scope?: 'user'|'machine', platform?: string, exec?: Function, timeoutMs?: number}} [o]
 */
export function dpapiUnprotect(base64, { scope = 'user', platform = process.platform, exec = execFileSync, timeoutMs = 30_000 } = {}) {
  if (!DPAPI_SCOPES.includes(scope)) throw new DpapiError(`scope must be one of: ${DPAPI_SCOPES.join(', ')}`, 'DPAPI_SCOPE');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new DpapiError('the file is not a DPAPI value (base64 expected)', 'DPAPI_FORMAT');
  const script = `${HEAD} $b=[Convert]::FromBase64String($in.Trim()); $r=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::${SCOPE_NAME[scope]}); [Console]::Out.Write([Text.Encoding]::UTF8.GetString($r))`;
  return run(script, base64, { platform, exec, timeoutMs });
}
