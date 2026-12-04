import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Docker publishes a port on every interface and walks around ufw: "9002:9002" would open the application to the
// whole internet. Every published port of our compose files must be bound to the loopback address.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const files = ['docker-compose.yml', 'templates/app/docker-compose.yml'];

describe('docker-compose publishes ports on 127.0.0.1 only', () => {
  for (const f of files) {
    it(f, () => {
      const lines = readFileSync(path.join(root, f), 'utf8').split('\n');
      const ports = [];
      let inPorts = false;
      for (const raw of lines) {
        const line = raw.replace(/#.*$/, '');
        if (/^\s*ports:\s*$/.test(line)) { inPorts = true; continue; }
        if (inPorts) {
          const m = line.match(/^\s*-\s*["']?([^"'\s]+)["']?\s*$/);
          if (m) ports.push(m[1]); else if (line.trim()) inPorts = false;
        }
      }
      expect(ports.length).toBeGreaterThan(0);
      for (const p of ports) expect(p, `unbound port in ${f}`).toMatch(/^(127\.0\.0\.1|\[::1\]):/);
    });
  }
});
