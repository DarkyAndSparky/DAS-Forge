/**
 * External programs and packages that the CONFIGURED features need and that are not installed with the core:
 * the rclone program (storage type "rclone"), ffprobe (media), the PostgreSQL driver packages. Each message says where to get it.
 * Reads only (starts `rclone version` / `ffprobe -version`, tries to resolve a package).
 */
import { spawn } from 'node:child_process';
import { createFfprobe } from '../../media/probe.js';

function version(bin, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let out = ''; let done = false;
    const end = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    let child;
    try { child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'ignore'], shell: false, windowsHide: true }); } catch { return resolve(null); }
    const t = setTimeout(() => { child.kill(); end(null); }, timeoutMs);
    child.stdout.on('data', (d) => { if (out.length < 4096) out += d; });
    child.on('error', () => end(null));
    child.on('close', (code) => end(code === 0 ? out.split('\n')[0].trim().slice(0, 80) : null));
  });
}

const resolvable = (name) => { try { import.meta.resolve(name); return true; } catch { return false; } };

export async function externalToolChecks({ appConfig = {}, resolvePackage = resolvable, run = version, ffprobeAvailable = null } = {}) {
  const out = [];

  const binaries = [...new Set((appConfig?.storage?.targets ?? []).filter((t) => t.type === 'rclone').map((t) => t.config?.binary ?? 'rclone'))];
  for (const bin of binaries) {
    const v = await run(bin, ['version']);
    out.push(v
      ? { name: 'Program: rclone', status: 'ok', message: v }
      : { name: 'Program: rclone', status: 'warn', message: `"${bin}" does not start, but a storage place uses it - install rclone (https://rclone.org/install/ , source https://github.com/rclone/rclone) or set config.binary to its full path` });
  }

  if (appConfig?.media?.enabled) {
    const p = appConfig.media.ffprobePath;
    if (!p) out.push({ name: 'Program: ffprobe', status: 'warn', message: 'media is on but media.ffprobePath is not set: uploaded files are accepted without being examined (duration, codecs) - to examine them install ffmpeg (https://ffmpeg.org/download.html) and set the path' });
    else {
      const ok = ffprobeAvailable ? await ffprobeAvailable(p) : await createFfprobe({ path: p }).available();
      out.push(ok
        ? { name: 'Program: ffprobe', status: 'ok', message: 'starts' }
        : { name: 'Program: ffprobe', status: 'warn', message: `${p} does not start - install ffmpeg (https://ffmpeg.org/download.html) or correct media.ffprobePath` });
    }
  }

  if (appConfig?.database?.driver === 'postgres') {
    const miss = ['@das-forge/db-postgres', 'pg'].filter((n) => !resolvePackage(n));
    out.push(miss.length === 0
      ? { name: 'Package: PostgreSQL driver', status: 'ok', message: 'installed' }
      : { name: 'Package: PostgreSQL driver', status: 'fail', message: `missing: ${miss.join(', ')} - run "npm install @das-forge/db-postgres pg" (the PostgreSQL server: https://www.postgresql.org/download/)` });
  }
  return out;
}
