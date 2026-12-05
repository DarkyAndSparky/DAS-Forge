/**
 * Ready-made files that let the operating system restart the application when it dies (the application cannot do it itself).
 * Generated text only: nothing is installed or changed. Kinds:
 *   - `systemd`  Linux unit file (`Restart=on-failure`, pause between starts, limit of rapid restarts, hardening options);
 *   - `nssm`     Windows .cmd that registers the app as a service with NSSM (https://nssm.cc/download): restart on exit,
 *                pause 5 s, throttle, log files with rotation;
 *   - `winsw`    note only: WinSW (https://github.com/winsw/winsw) is the alternative with an XML file - not generated.
 * The service sets `DAS_SUPERVISED=<kind>`: `doctor` reads it to know that a supervisor exists.
 */

const NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,40}$/;
const bad = (s) => /[\r\n"']/.test(String(s));

export function renderServiceFile({ kind, name = 'das-app', workdir, node, entry = 'src/server.js', user = null, env = {} }) {
  if (!NAME_RE.test(name)) throw new Error('service name: letters, digits, "-" and "_", up to 41 characters, starts with a letter');
  if (!workdir || bad(workdir) || (node && bad(node)) || bad(entry) || (user && bad(user))) throw new Error('workdir, node, entry and user must be set and must not contain quotes or line breaks');
  for (const [k, v] of Object.entries(env)) if (!/^[A-Z_][A-Z0-9_]*$/.test(k) || bad(v)) throw new Error(`bad environment entry ${k}`);
  const extra = Object.entries(env);
  if (kind === 'systemd') {
    return [
      '[Unit]', `Description=${name}`, 'After=network-online.target postgresql.service', 'Wants=network-online.target', 'StartLimitIntervalSec=300', 'StartLimitBurst=5', '',
      '[Service]', 'Type=simple', `WorkingDirectory=${workdir}`, `ExecStart=${node ?? '/usr/bin/node'} ${entry}`, ...(user ? [`User=${user}`] : []),
      'Restart=on-failure', 'RestartSec=5', 'TimeoutStopSec=30', 'KillSignal=SIGTERM',
      'Environment=NODE_ENV=production', 'Environment=DAS_SUPERVISED=systemd', ...extra.map(([k, v]) => `Environment=${k}=${v}`),
      'EnvironmentFile=-/etc/' + name + '.env',
      'NoNewPrivileges=true', 'ProtectSystem=full', 'PrivateTmp=true', '',
      '[Install]', 'WantedBy=multi-user.target', '',
      `# Install: copy to /etc/systemd/system/${name}.service, put secrets (env:NAME values) into /etc/${name}.env (chmod 600),`,
      `# then: systemctl daemon-reload && systemctl enable --now ${name}   (status: systemctl status ${name}, logs: journalctl -u ${name})`, '',
    ].join('\n');
  }
  if (kind === 'nssm') {
    const n = node ?? 'C:\\Program Files\\nodejs\\node.exe';
    const envs = ['NODE_ENV=production', 'DAS_SUPERVISED=nssm', ...extra.map(([k, v]) => `${k}=${v}`)];
    return [
      'REM Run as Administrator. NSSM: https://nssm.cc/download (put nssm.exe into PATH). Secrets (env:NAME values) go to Windows system environment variables.',
      `nssm install ${name} "${n}" "${entry}"`,
      `nssm set ${name} AppDirectory "${workdir}"`,
      `nssm set ${name} AppEnvironmentExtra ${envs.map((e) => `"${e}"`).join(' ')}`,
      `nssm set ${name} Start SERVICE_AUTO_START`,
      `nssm set ${name} AppExit Default Restart`,
      `nssm set ${name} AppRestartDelay 5000`,
      `nssm set ${name} AppThrottle 10000`,
      `nssm set ${name} AppStopMethodConsole 30000`,
      `nssm set ${name} AppStdout "${workdir}\\logs\\service.out.log"`,
      `nssm set ${name} AppStderr "${workdir}\\logs\\service.err.log"`,
      `nssm set ${name} AppRotateFiles 1`,
      `nssm set ${name} AppRotateBytes 10485760`,
      `nssm start ${name}`,
      'REM Status: nssm status ' + name + '   Restart: nssm restart ' + name + '   Remove: nssm remove ' + name + ' confirm', '',
    ].join('\r\n');
  }
  throw new Error('kind must be systemd or nssm');
}
