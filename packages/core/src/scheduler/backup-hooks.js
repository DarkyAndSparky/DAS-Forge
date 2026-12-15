import { execFile } from 'node:child_process';

/** Hook = { command: string, args?: string[], timeoutSec?: number }. Started without a shell: no quoting tricks, no injection. */
export const HOOK_DEFAULT_TIMEOUT_SEC = 120;
const MAX_OUTPUT = 4000;

export class BackupHookError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'BackupHookError';
    this.code = code;
  }
}

/** Throws on a malformed hook; used by the config schema and by createBackupJob. */
export function validateHook(hook, label = 'hook') {
  if (!hook || typeof hook !== 'object') throw new BackupHookError(`${label}: expected { command, args?, timeoutSec? }`, 'HOOK_INVALID');
  if (typeof hook.command !== 'string' || hook.command.trim() === '') throw new BackupHookError(`${label}: command is required`, 'HOOK_INVALID');
  if (hook.args !== undefined && (!Array.isArray(hook.args) || hook.args.some((a) => typeof a !== 'string'))) throw new BackupHookError(`${label}: args must be an array of strings`, 'HOOK_INVALID');
  if (hook.timeoutSec !== undefined && (!Number.isInteger(hook.timeoutSec) || hook.timeoutSec < 1)) throw new BackupHookError(`${label}: timeoutSec must be a positive integer`, 'HOOK_INVALID');
}

/**
 * Runs one hook. Resolves `{ exitCode, output }`; a non-zero exit, a timeout or a missing program
 * rejects with BackupHookError (code HOOK_FAILED / HOOK_TIMEOUT).
 * `env` is added to the environment of the program (DAS_BACKUP_* values).
 */
export function runHook(hook, { env = {}, label = 'hook', execFileFn = execFile } = {}) {
  validateHook(hook, label);
  const timeoutMs = (hook.timeoutSec ?? HOOK_DEFAULT_TIMEOUT_SEC) * 1000;
  return new Promise((resolve, reject) => {
    execFileFn(hook.command, hook.args ?? [], { env: { ...process.env, ...env }, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      const output = `${stdout ?? ''}${stderr ?? ''}`.trim().slice(-MAX_OUTPUT);
      if (!err) return resolve({ exitCode: 0, output });
      if (err.killed) return reject(new BackupHookError(`${label}: timed out after ${hook.timeoutSec ?? HOOK_DEFAULT_TIMEOUT_SEC} s`, 'HOOK_TIMEOUT'));
      const exit = typeof err.code === 'number' ? err.code : null;
      return reject(new BackupHookError(`${label}: ${exit === null ? `could not start (${err.code ?? err.message})` : `exit code ${exit}`}${output ? `: ${output.slice(-300)}` : ''}`, 'HOOK_FAILED'));
    });
  });
}
