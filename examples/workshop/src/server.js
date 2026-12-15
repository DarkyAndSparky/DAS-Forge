import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

import express from 'express';
import cookieParser from 'cookie-parser';

import { CORE_VERSION, http, auth, audit, files, realtime, scheduler as schedulerModule, database as databaseModule, health, certs, logs, ui as uiModule, admin as adminModule, integrations as integrationsModule, branding, maintenance as maintenanceModule, announcement as announcementModule, observability, deviceTokens as deviceTokensModule, clientApi as clientApiModule, sync as syncModule, privacy, policy as policyModule, security as securityModule, cli as cliModule, about as aboutModule, liveConsole } from '@das-forge/core';
import { buildContext, buildAlerts } from './context.js';
import { formatStartBanner } from './banner.js';
import { buildDoctorCategories } from './doctor-categories.js';
import { registerRoutes, permissionsForRole } from './routes.js';
import { ROLES, ADMIN_ROLE } from './roles.js';
import { seedAssetsIfEmpty } from './records.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_VERSION = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')).version;

/**
 * Builds the Express app from an already-built context - NO listening,
 * no scheduler, no signal handlers. Exported so a test can boot the
 * REAL middleware stack (real Express, real cookie-parser, real body
 * parsing) on an ephemeral port instead of the hand-written fake app in
 * routes.test.js (audit D01).
 *
 * Middleware order matters and is deliberate:
 *   requestId        first, so even a body-parse error carries an id
 *   securityHeaders  CSP nonce + headers on every response, errors included
 *   createCompression gzip/br for compressible bodies; SSE is never compressed
 *   createCors       exact-origin allow-list; preflight answered before CSRF
 *   cookieParser     CSRF's last-resort check reads req.cookies
 *   csrfProtection   before any body parsing / handler can act on a forged request
 *   express.json     honours server.bodyLimit (default was 100kb, ignoring config)
 *   session           express-session (signed cookie, SQLite store) -> req.session
 *   attachUser        the ONLY place req.user is set (from req.session.user)
 *   /health          before the rate limiter: a probe must never be throttled
 *   rate limiter     general per-IP budget for everything after it
 */
export function createApp(ctx) {
  const { appConfig, db, vendorIdentity, authProvider, runBackupJob, moduleRegistry, uploadsDir, migrationsDir } = ctx;
  let migrationsCache = [];
  // Silent unless the caller passes a logger (tests), so the suite stays quiet.
  const logger = ctx.logger ?? logs.createLogger({ level: 'silent' });
  const { server: serverConfig, security } = appConfig;

  // With PostgreSQL, events also reach the other processes (a separate administration process); otherwise in-process only.
  const eventBus = realtime.createSharedEventBus({ db, log: (m) => logger.warn(`[events] ${m}`) });

  const app = express();
  http.applyServerSettings(app, serverConfig);

  app.use(http.requestId());
  if (serverConfig.role === 'web' || serverConfig.role === 'worker') app.use(http.adminOff()); // this process does not serve the panel
  // With server.admin.port set, the administration panel is served only on its own listener; elsewhere it answers 404.
  const adminListener = http.resolveAdminListener(serverConfig);
  if (adminListener) app.use(http.adminGate({ port: adminListener.port }));
  if (serverConfig.admin?.allowedNets?.length) app.use(http.adminNets({ nets: serverConfig.admin.allowedNets }));
  // The brand block (the administrator's name and logo, else the app's own) shown on every page, read per request.
  // Page templates read these synchronously. On SQLite that is a direct read; on PostgreSQL (asynchronous only) it is the last
  // known value, refreshed in the background at most every 2 s (the first page after a start may show the app's own brand).
  const snapshot = (read, initial) => {
    let value = initial, at = 0, busy = false;
    return () => {
      if (!busy && Date.now() - at > 2000) { busy = true; read().then((v) => { value = v; }, () => {}).finally(() => { at = Date.now(); busy = false; }); }
      return value;
    };
  };
  const dbAsyncOnly = databaseModule.isAsyncOnly(db);
  const brand = dbAsyncOnly ? snapshot(() => branding.brandBlockHtmlAsync(databaseModule.asyncDb(db), vendorIdentity), branding.brandBlockHtml(null, vendorIdentity)) : () => branding.brandBlockHtml(db, vendorIdentity);
  // The administrator's support address (Appearance) for the help block of the error pages.
  const supportEmail = dbAsyncOnly ? snapshot(async () => (await branding.getCompanyBrandingAsync(databaseModule.asyncDb(db))).supportEmail ?? '', '') : () => branding.supportEmailOf(db);
  // One interface language everywhere: ?lang=ru|en is remembered in a cookie and read by every page.
  app.use(uiModule.localeMiddleware());
  // Policy pages + cookie notice (texts editable in /admin/policy); the notice/footer are inserted into pages via res.locals.pageEnd.
  const dependencySources = [
    { packageJsonPath: path.resolve(__dirname, '../../../packages/core/package.json'), nodeModulesDir: [path.resolve(__dirname, '../../../node_modules'), path.resolve(__dirname, '../../../packages/core/node_modules')] },
    { packageJsonPath: path.resolve(__dirname, '../package.json'), nodeModulesDir: [path.resolve(__dirname, '../node_modules'), path.resolve(__dirname, '../../../node_modules')] },
  ];
  const policy = policyModule.createPolicy({ db, appName: 'Workshop', dependencySources });
  app.use((req, res, next) => { res.locals.pageEnd = (locale) => policy.pageEnd(req, res, locale); next(); });
  // The announcement banner (admin panel -> Announcement) is put above the page header by the shell below via res.locals.banner.
  const announcement = announcementModule.createAnnouncement({ db });
  const bannerNow = dbAsyncOnly ? snapshot(async () => (await announcement.activeAsync()) ?? null, null) : null;
  app.use((req, res, next) => {
    res.locals.banner = (locale) => {
      if (!bannerNow) return announcement.bannerHtml(locale, { nonce: res.locals?.cspNonce });
      const st = bannerNow();
      return st ? announcementModule.renderBanner(st, locale, { nonce: res.locals?.cspNonce }) : '';
    };
    next();
  });
  // Guards (auth, CSRF, rate limit, validation, bans) answer browsers with the branded page, API clients with JSON.
  app.use(http.errorResponder(vendorIdentity, { loginUrl: '/login', brand, supportEmail, bodyEnd: (req, res, locale) => policy.pageEnd(req, res, locale) }));
  // Host-name check (audit S-08): an unknown Host gets 421 (server.hostCheck; 'auto' = enforce once a name is configured).
  const hostPolicy = http.hostPolicyFromConfig(appConfig);
  app.use(http.hostGuard({
    mode: hostPolicy.mode, allowedHosts: hostPolicy.names, trustProxy: Boolean(appConfig.server.trustProxy),
    onViolation: (v) => { try { audit.logAsync(databaseModule.asyncDb(db), { actor: null, action: 'security.host_rejected', entity: 'host', result: 'denied', meta: { host: v.host, path: v.path, mode: v.mode }, ip: v.ip }).catch(() => {}); } catch { /* a failing log must not break the answer */ } },
  }));
  // Hourly request/error counters for the admin charts (flushed to the DB in batches).
  // Prometheus metrics (observability.metrics.enabled): needs the package "@prometheus-io/client"; off by default.
  const promConfig = appConfig.observability?.metrics;
  const zbxConfig = appConfig.observability?.zabbix;
  const zbx = zbxConfig?.enabled ? observability.createZabbixEndpoint({ version: CORE_VERSION }) : null; // Zabbix JSON: the same gauges as Prometheus, no extra package
  const gauges = observability.combineGauges(ctx.prom ?? null, zbx);
  const prom = ctx.prom ?? null; // made by the entry point (it needs an await), null when metrics are off
  if (prom || zbx) {
    observability.registerCoreGauges(gauges, {
      db, mailQueue: ctx.emailQueue,
      lastBackupAt: () => schedulerModule.listBackups(appConfig.backup.destinations ?? []).filter((b) => b.createdAt).map((b) => new Date(b.createdAt).getTime()).sort((a, b) => b - a)[0] ?? null,
    });
    if (prom) app.use(prom.middleware());
  }
  const metrics = adminModule.createMetrics(db);
  app.use(metrics.middleware());
  app.use(logs.accessLog(logger, { skip: (req) => ['/health', '/livez', '/readyz'].includes(req.path), ipMode: 'truncate' }));
  app.use(http.securityHeaders({ reportOnly: security.csp?.reportOnly ? { reportUri: (security.csp?.reportPath ?? '/csp-report') } : false }));
  app.use(http.cachePolicy()); // default Cache-Control: no-store, hashed files immutable; a handler's own header wins
  app.use(http.createCompression());
  // (after the security headers: the page needs the CSP nonce and nosniff) Public "About" page; the "Powered by DAS-Forge" line of every page leads here. The author is taken from the repository owner: change it here.
  aboutModule.mountAboutPage(app, {
    appName: 'Workshop', appVersion: PACKAGE_VERSION, brand, licenseUrl: '/policy/license', security: appConfig.security.securityTxt, author: { name: 'DarkyAndSparky', url: 'https://github.com/DarkyAndSparky' },
    apps: [{ name: 'Workshop', version: PACKAGE_VERSION, description: 'Reference application of the platform' }],
  });
  // Allow-list from security.cors.origins; empty list = no CORS headers at all.
  // Before CSRF so a preflight (OPTIONS, no cookies) is answered, not rejected.
  app.use(http.createCors({ origins: security.cors.origins }));
  app.use(cookieParser());
  // Devices (desktop/mobile applications) sign in with a token instead of a cookie: BEFORE csrfProtection, which lets such requests through.
  const devices = deviceTokensModule.createDeviceTokens({ db });
  // The API clients are written against: version, the minimum version of each client application (ctx.minClientVersions, e.g. { desktop: '1.2.0' }), the OpenAPI document.
  const apiVersion = '1.0.0';
  const api = http.createApiDescription({ title: 'Workshop API', version: apiVersion, description: 'Device sign-in and the routes a desktop or mobile application uses.' });
  const feedFailed = prom?.addCounter?.({ name: 'sync_feed_failures_total', help: 'Changes that could not be written to the offline change feed (the change itself was rolled back)' });
  const syncFeed = syncModule.createSync({ db, api, onFailure: () => feedFailed?.() }); // change feed for offline clients
  app.use(http.clientVersionGate({ apiVersion, minimum: ctx.minClientVersions ?? {} }));
  app.get('/api/meta', http.apiMetaHandler({ apiVersion, serverVersion: PACKAGE_VERSION, minimum: ctx.minClientVersions ?? {} }));
  app.use(devices.bearerAuth({ loadUser: async (id) => { const u = await auth.findUserByIdAsync(databaseModule.asyncDb(db), id); return u && !u.disabled ? { id: u.id, username: u.username, role: u.role, permissions: permissionsForRole(u.role) } : null; } }));
  if (security.csrf) {
    app.use(
      http.csrfProtection({
        trustProxy: serverConfig.trustProxy,
        trustedOrigins: security.cors.origins,
        exemptPaths: [(security.csp?.reportPath ?? '/csp-report'), '/device/start', '/device/poll', '/device/redeem'], // the three public device routes: a desktop webview sends a foreign Origin
        strictPaths: ['/login'], // a login without Origin, Sec-Fetch-Site or Referer is refused (audit S-09)
        sessionCookieName: http.sessionCookieName({ hostPrefix: appConfig.auth.hostCookiePrefix }),
      })
    );
  }
  // Violation reports of the report-only policy (security.csp?.reportOnly): answered before any body parsing, written to the audit log.
  if (security.csp?.reportOnly) {
    app.post((security.csp?.reportPath ?? '/csp-report'), http.cspReports({ onReport: (r, req) => { try { audit.logAsync(databaseModule.asyncDb(db), { actor: null, action: 'security.csp_violation', entity: 'csp', result: 'failure', meta: r, requestId: req.id, ip: req.ip }).catch(() => {}); } catch { /* a failing log must not break the report */ } } }));
  }
  // The scrape endpoint answers before sessions and body parsing; 404 for anyone who is not allowed (token or address).
  if (prom) app.get(promConfig.path, prom.handler({ token: promConfig.token, allowIps: promConfig.allowIps }));
  if (zbx) app.get(zbxConfig.path, zbx.handler({ token: zbxConfig.token, allowIps: zbxConfig.allowIps }));
  app.use(express.json({ limit: serverConfig.bodyLimit }));
  // The session middleware and attachUser run globally - attachUser is the ONLY
  // place req.user gets set, but it doesn't block unauthenticated requests itself
  // (that's requireAuth()'s job on individual routes), so public routes still work.
  // The cookie is signed with a key derived from auth.sessionSecret; previous
  // secrets only verify, so rotating the secret does not log anyone out.
  const sessionStore =
    ctx.sessionStore ??
    auth.createSessionStoreAsync({ db, ttlMs: appConfig.auth.sessionTtlMs, idleTimeoutMs: appConfig.auth.sessionIdleTimeoutMs });
  app.use(
    http.createSessionMiddleware({
      store: sessionStore,
      secret: [appConfig.auth.sessionSecret, ...(appConfig.auth.previousSessionSecrets ?? [])],
      ttlMs: appConfig.auth.sessionTtlMs,
      cookieName: http.sessionCookieName({ hostPrefix: appConfig.auth.hostCookiePrefix }),
    })
  );
  // K05: role and disabled flag are re-read (cached 30 s), so a missed revocation cannot keep old rights
  app.use(
    http.attachUser({
      revalidate: async (id, snapshot) => {
        const u = await auth.findUserByIdAsync(databaseModule.asyncDb(db), id);
        if (!u || u.disabled) return null;
        return u.role === snapshot.role ? snapshot : { ...snapshot, role: u.role, permissions: permissionsForRole(u.role) };
      },
    })
  );
  // Banned IPs / users are stopped here, after the session is attached so a banned user is recognised.
  const bans = ctx.bans ?? securityModule.createBansAsync(db);
  const ipBan = ctx.ipBan ?? securityModule.createIpBanPolicyAsync({ db, bans, config: appConfig.security?.ipBan });
  app.use(bans.middleware());
  // Maintenance mode (admin panel -> Maintenance): visitors get the 503 page, administrators and sign-in pass.
  const maintenance = maintenanceModule.createMaintenance({ db });
  if (prom || zbx) observability.registerCoreGauges(gauges, { maintenance }); // only the maintenance gauge: the other sources were registered above
  app.use((dbAsyncOnly ? maintenance.middlewareAsync : maintenance.middleware)({ vendorIdentity, brand, supportEmail, bodyEnd: (req, res, locale) => policy.pageEnd(req, res, locale) }));

  // Unauthenticated on purpose (§4.5): a load balancer/monitoring probe
  // has no session, and this must answer even when auth itself is the
  // thing that's broken.
  // minimal: no version/uptime for an unauthenticated caller; isShuttingDown
  // flips the probe to 503 as soon as shutdown starts (readiness).
  app.use(http.securityTxt(security.securityTxt)); // public; nothing is served until a contact is configured
  app.get('/health', health.healthHandler(db, { version: PACKAGE_VERSION, minimal: true, isShuttingDown: ctx.isShuttingDown }));
  health.mountProbes(app, { db, isShuttingDown: ctx.isShuttingDown }); // /livez (alive) and /readyz (ready for traffic) for Docker and Kubernetes

  const rateStore = security.rateLimit.store === 'database' ? http.createDbRateStore({ db }) : null;
  app.use(http.createRateLimiter({ ...security.rateLimit, store: rateStore ?? undefined }));

  const appRoutes = registerRoutes(app, { sync: syncFeed, deviceTokens: devices, onLock: ctx.onLock ?? null, bans, ipBan, db, authProvider, eventBus, moduleRegistry, uploadsDir, appConfig, migrationsDir, runBackupJob, emailService: ctx.emailService, logger, logDestination: ctx.logDestination, vendorIdentity });

  deviceTokensModule.mountDeviceRoutes({ app, deviceTokens: devices, requireAuth: http.requireAuth, api });
  // The minimum client's JSON: legal documents and their acceptance, about, own account and devices (the licence must be accepted by a client).
  clientApiModule.createClientApi({ db, policy, deviceTokens: devices, appName: 'Workshop', appVersion: PACKAGE_VERSION, dependencySources, api }).mount({ app, requireAuth: http.requireAuth });
  syncFeed.mount({ app, requireAuth: http.requireAuth });
  app.get('/openapi.json', http.requireAuth(), api.handler());
  policy.mount(app);

  // Admin section: login + `admin.access` required, theme from the app's own tokens.
  // Fresh confirmation before dangerous administration actions (off unless security.stepUp.enabled).
  const stepUp = appConfig.security.stepUp?.enabled
    ? adminModule.createStepUp({ db, authProvider, totpKey: appConfig.auth.totpEncryptionKey ?? null, maxAgeMs: appConfig.security.stepUp.maxAgeMinutes * 60_000 })
    : null;
  stepUp?.mount(app, { requireAuth: http.requireAuth });
  // "Integrations" section of the admin panel: only when there is something configured (1С, Bitrix24)
  const integrationsRegistry = appConfig.integrations?.targets?.length ? integrationsModule.buildIntegrations(appConfig, { allowed: ctx.allowlist?.allowed ?? null, db }) : null;
  adminModule.createAdmin({
    integrations: integrationsRegistry,
    stepUp: stepUp ? [stepUp.middleware] : [],
    incidents: privacy.createIncidentRegister(db),
    erasures: { operations: ctx.erasureOperations, resume: (id, o) => ctx.eraseUserData({ resumeId: id, ...o }) },
    devices, // section "Devices" (list, revoke, QR pairing)
    processingRegistry: () => privacy.buildProcessingRegistry({ moduleRegistry: ctx.moduleRegistry, config: ctx.appConfig }),
    db, metrics, bans, ipBan, policy, maintenance, announcement, vendorIdentity,
    limits: { db: { max: 1024 ** 3 }, audit: { max: 5_000_000 }, sessions: { max: 10_000 } }, // overview: "of limit" bars; sample values for the demo
    controlPath: '/control', // backups, maintenance, announcement, tasks, mail: application operation, apart from /admin
    scheduler: ctx.schedulerHolder ? { listJobs: () => ctx.schedulerHolder.current?.listJobs() ?? [], runNow: (n) => ctx.schedulerHolder.current.runNow(n) } : null,
    taskSchedules: ctx.schedulerHolder ? { set: (n, v) => ctx.schedulerHolder.taskSchedules.set(n, v), reset: (n) => ctx.schedulerHolder.taskSchedules.reset(n), isOverridden: (n) => ctx.schedulerHolder.taskSchedules?.isOverridden(n) ?? false } : null,
    mfaFixedRole: (role) => (appConfig.auth.totp?.requiredRoles ?? []).includes(role) || (role === 'admin' && process.env.DAS_REQUIRE_ADMIN_2FA === '1'),
    passwordPolicy: auth.createPasswordPolicy({ db, config: appConfig.auth.passwordPolicy, blocklistFile: appConfig.auth.passwordBlocklistFile, appName: 'Workshop' }),
    managedTasks: { backup: 'backups', 'alerts-doctor': 'about' },
    mail: ctx.emailQueue ? { queue: ctx.emailQueue, service: ctx.emailService } : null,
    config: appConfig,
    auditAccess: { read: 'audit.read', export: 'audit.export' },
    configSources: ctx.configSources ?? null,
    migrations: ctx.migrationsDir ? () => { cliModule.migrationStatusAsync(db, ctx.migrationsDir).then((r) => { migrationsCache = r; }, () => {}); return migrationsCache; } : null, // the overview tile is synchronous: it shows the last known status and refreshes it in the background
    userManagement: { authProvider, roles: ROLES, adminRole: ADMIN_ROLE, allowDelete: true, email: { service: ctx.emailService, baseUrl: appConfig?.email?.baseUrl }, onPasswordReset: (u) => appRoutes.forgetLoginFailures(u.username), onUnlock: (u) => appRoutes.forgetLoginFailures(u.username), lockouts: { list: () => appRoutes.lockouts(), unlock: (k, key) => appRoutes.unlockLockout(k, key) } },
    alerts: ctx.alerts ?? null, alertsMail: ctx.alertsMail ?? false,
    appearance: { uploadsDir: ctx.uploadsDir, uploadStore: files.createUploadStoreFromConfig(appConfig, { localDir: branding.brandingUploadDir(ctx.uploadsDir), subdir: 'branding' }), fallbackName: 'Workshop' },
    logDestination: ctx.logDestination,
    // "Storage" page: where backups, the audit trail and logs go, and a connection check per place.
    storage: ctx.storageAdmin,
    protection: securityModule.createProtectionAdmin({ appConfig: ctx.appConfig, rootDir: ctx.repoRoot }),
    backups: {
      list: () => schedulerModule.listBackups(appConfig.backup.destinations ?? []),
      run: runBackupJob,
      verify: (file) => schedulerModule.verifyBackupFile(databaseModule.createSqliteAdapter, file, { encryptionKey: appConfig.backup?.encryptionKey ?? null }),
      schedule: { get: () => ctx.schedulerHolder?.backupSchedule?.get() ?? { enabled: false, schedule: null, time: null, nextRun: null }, set: (v) => ctx.schedulerHolder.backupSchedule.set(v) },
      info: { retentionDays: appConfig.backup.retentionDays, destinations: (appConfig.backup.destinations ?? []).map((d) => d.id) },
    },
    about: {
      packageJsonPath: path.resolve(__dirname, '../package.json'),
      nodeModulesDir: [path.resolve(__dirname, '../node_modules'), path.resolve(__dirname, '../../../node_modules')],
      appName: 'workshop', appVersion: PACKAGE_VERSION,
      health: dbAsyncOnly ? snapshot(() => health.checkHealthAsync(databaseModule.asyncDb(db), { version: PACKAGE_VERSION }), null) : () => health.checkHealth(db, { version: PACKAGE_VERSION }), // the admin overview reads it synchronously
      doctor: () => health.runDoctor(buildDoctorCategories(ctx, () => db, { inProcess: true, logger, scheduler: ctx.schedulerHolder?.current ?? null })),
      supportBundle: async () => health.buildSupportBundle({ version: PACKAGE_VERSION, collect: async () => ({ 'doctor.json': await health.runDoctor(buildDoctorCategories(ctx, () => db, { inProcess: true, logger })) }) }),
      doctorSchedule: { get: () => ctx.schedulerHolder?.doctorSchedule?.get() ?? { enabled: false, schedule: null, time: null, nextRun: null }, set: (v) => ctx.schedulerHolder.doctorSchedule.set(v) },
    }, dbFilePath: ctx.dbFilePath })
    .mount(app, { requireAuth: http.requireAuth, requirePermission: http.requirePermission });

  // Branded 404/500 - must be registered LAST, after every real route.
  app.use(http.notFoundHandler(vendorIdentity, { loginUrl: '/login', brand, supportEmail, bodyEnd: (req, res, locale) => policy.pageEnd(req, res, locale) }));
  app.use(http.errorPageHandler(vendorIdentity, { logger, loginUrl: '/login', brand, supportEmail, bodyEnd: (req, res, locale) => policy.pageEnd(req, res, locale) }));

  return { app, eventBus, metrics, devices, syncFeed, rateStore, maintenance, closeLockouts: appRoutes.closeLockouts };
}

async function main() {
  const ctx = await buildContext();
  const { appConfig, db, runBackupJob, migrationsDir, certDir } = ctx;
  const dbAsyncOnly = databaseModule.isAsyncOnly(db);

  // One server per database, and `backup restore` refuses while it runs (audit G02).
  // The lock is released on shutdown; a crashed server's lock is recognized as dead by its pid.
  files.configureImageConcurrency(appConfig.uploads.imageProcessing);
  const releaseServerLock = ctx.serverLockFile ? schedulerModule.acquireFileLock(ctx.serverLockFile, { staleMs: Infinity, takeOverSelf: true }) : null;
  if (ctx.serverLockFile && !releaseServerLock) {
    // eslint-disable-next-line no-console
    console.error(`[workshop] another server (or a restore) holds ${ctx.serverLockFile} - not starting`);
    process.exit(1);
  }

  // Migrate-on-boot: `npm start` on a genuinely fresh database must not
  // 500 on the first request to a route backed by a table that only
  // exists after `migrate` has run. Idempotent - already-applied
  // migrations are skipped by runMigrations() itself.
  const migrationResult = await cliModule.runMigrationsAsync(db, migrationsDir, { backupDir: ctx.preMigrateDir ?? null, onBackup: (e) => cliModule.auditBackup(db, e) });
  if (migrationResult.applied.length > 0) {
    const names = migrationResult.applied.map((m) => m.name).join(', ');
    // eslint-disable-next-line no-console
    console.log(`[workshop] applied ${migrationResult.applied.length} migration(s): ${names}`);
  }

  // Demo data for a fresh database - no-op once the table already has rows.
  await seedAssetsIfEmpty(db);

  // logging.sinks: where lines go (stdout, a file on another disk, syslog, HTTP). Without sinks the
  // default is plain stdout/stderr. Point one sink off this machine so deleted local logs survive.
  const logDestination = appConfig.logging.sinks.length > 0
    ? logs.createLogDestination({
        sinks: appConfig.logging.sinks,
        buffer: appConfig.logging.buffer,
        localFallback: appConfig.logging.localFallback,
        appName: 'workshop',
        limits: logs.createLogLimitsStore({ db: ctx.db }), // file log limits changed in the admin / console
      })
    : null;
  const logger = logs.createLogger({
    level: appConfig.logLevel ?? 'info',
    base: { app: 'workshop' },
    stream: logDestination ?? undefined,
    // readable lines in an interactive development terminal; JSON everywhere else
    pretty: appConfig.env !== 'production' && Boolean(process.stdout.isTTY),
  });
  // A copy of the audit trail in the log stream: what an intruder deletes from the database still exists remotely.
  const stopAuditMirror = logs.mirrorAuditToLogs(audit.onEntry, logger, { mode: appConfig.logging.auditMirror });
  let lifecycle = null;
  // A restored older backup may contain people who were erased since: erase them again before serving (audit F08).
  const reErased = await ctx.reapplyErasures();
  if (reErased.reapplied.length > 0) logger.warn('re-applied erasures after a restore', { count: reErased.reapplied.length });

  const alertSet = buildAlerts(ctx, logger);
  // Audit entries that could not be written: counted per category and raised as an alert (critical ones also fail their operation).
  const auditFailed = ctx.prom?.addCounter?.({ name: 'audit_write_failures_total', help: 'Audit entries that could not be written, by category', labelNames: ['category'] });
  audit.setAuditFailureHandler(({ category, action, error }) => {
    auditFailed?.({ category });
    void alertSet?.alerts.raise({ key: `audit-write:${category}`, severity: category === 'critical' ? 'critical' : 'warning', title: 'An audit entry could not be written', message: `${category}: ${action}: ${error?.message ?? error}` });
  });
  const schedulerHolder = { current: null }; // the scheduler is created after the app; the admin "Tasks" section reads it through this
  const promSettings = appConfig.observability?.metrics;
  const prom = promSettings?.enabled ? await observability.createPrometheusMetrics({ defaultMetrics: promSettings.defaultMetrics }) : null;
  const { app, eventBus, metrics, closeLockouts, devices, syncFeed, rateStore, maintenance } = createApp({ ...ctx, prom, schedulerHolder, logger, logDestination, alerts: alertSet?.alerts ?? null, alertsMail: alertSet?.mailConfigured ?? false, onLock: alertSet?.onLock ?? null, isShuttingDown: () => lifecycle?.isShuttingDown() ?? false });

  // §4.5f: HTTPS-only. 'self-signed' (the schema default) generates a
  // cert into data/certs on first start; 'standalone' reads
  // server.https.certPath/keyPath; 'reverse-proxy' stays plain HTTP and
  // requires server.trustProxy (enforced by applyServerSettings above).
  const tls = await http.loadOrCreateTls({ serverConfig: appConfig.server, certDir, certs });
  const server = http.createHttpServer(app, { serverConfig: appConfig.server, tls });
  // A worker serves nobody: it listens on the loopback only, on a free port (for the health probe of its own host).
  const { host, port } = appConfig.server.role === 'worker' ? { host: '127.0.0.1', port: 0 } : appConfig.server;
  await http.listenServer(server, { host, port });
  // The administration panel's own listener (server.admin.port): the same application and certificate on another address and port.
  const adminAddress = ['web', 'worker'].includes(appConfig.server.role) ? null : http.resolveAdminListener(appConfig.server);
  let adminListeners = null;
  if (adminAddress) {
    adminListeners = await http.listenAdmin({
      createServer: () => http.createHttpServer(app, { serverConfig: appConfig.server, tls }),
      address: adminAddress,
      onSkip: (h, err) => console.warn(`[workshop] administration panel: not listening on ${h} (${err.code ?? err.message})`), // eslint-disable-line no-console
    });
    // eslint-disable-next-line no-console
    console.log(`[workshop] administration panel on ${tls ? 'https' : 'http'}://${adminAddress.host}:${adminAddress.port} (${adminListeners.bound.map((b) => b.host).join(', ')}) only; the application's address answers 404 for it`);
  }
  // A renewed certificate (`cert renew`, or an external renewal in standalone mode) is picked up without a restart: SIGHUP, or the
  // files' modification time checked once a minute. A pair that does not match is refused and the old one keeps serving.
  let tlsReloader = null;
  if (tls) {
    const files = appConfig.server.https?.mode === 'standalone' ? { certPath: appConfig.server.https.certPath, keyPath: appConfig.server.https.keyPath } : certs.certFilePaths(certDir);
    tlsReloader = http.createTlsReloader({
      ...files,
      servers: () => [server, ...(adminListeners?.servers ?? [])],
      onReload: (e) => {
        if (e.ok) logger.info('TLS certificate reloaded');
        else logger.warn('TLS certificate NOT reloaded: the old one keeps serving', { reason: e.reason });
        audit.logAsync(databaseModule.asyncDb(db), { actor: 'system', action: 'tls.reload', entity: 'certificate', result: e.ok ? 'success' : 'failure', ...(e.ok ? {} : { meta: { reason: e.reason } }) }).catch(() => {});
      },
    }).start();
  }
  const scheme = tls ? 'https' : 'http';
  // Platform convention: HTTPS on 9N02 and a plain-HTTP port 9N01 that only redirects to it (workshop 9002 / 9001).
  const redirectPort = tls ? http.resolveRedirectPort(appConfig.server) : false;
  let redirectServer = null;
  if (redirectPort) {
    redirectServer = http.createHttpRedirectServer({
      httpsPort: port,
      canonicalHost: host === '0.0.0.0' || host === '::' ? 'localhost' : host,
      // Repeated hand-typed http:// hits are worth a line in the security stream (address shortened).
      onRedirect: ({ ip, method, path: hitPath, count, refused }) =>
        logger.warn('plain http request redirected to https', { stream: 'security', ip: logs.anonymizeIp(ip, 'truncate'), method, path: hitPath, hits: count, refused }),
      allowedHosts: [...appConfig.server.allowedHosts, ...(appConfig.email.baseUrl ? [new URL(appConfig.email.baseUrl).hostname] : [])],
    });
    await http.listenServer(redirectServer, { host, port: redirectPort });
    // eslint-disable-next-line no-console
    console.log(`[workshop] http://${host}:${redirectPort} redirects to ${scheme}://${host}:${port}`);
  }
  // eslint-disable-next-line no-console
  console.log(`[workshop] listening on ${scheme}://${host}:${port}`);
  const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  const live = liveConsole.liveConsoleSupported(); // a real, big enough terminal: the lettering stays pinned at the bottom instead
  // eslint-disable-next-line no-console
  console.log(`\n${formatStartBanner({ wordmark: !live, name: 'Workshop', appVersion: PACKAGE_VERSION, coreVersion: CORE_VERSION, url: `${scheme}://${shownHost}:${port}`, adminUrls: adminAddress ? [...new Set([`${scheme}://localhost:${adminAddress.port}`, `${scheme}://${adminAddress.host}:${adminAddress.port}`])] : null, bootstrap: ctx.bootstrap, credentialsFile: ctx.credentialsFile, showPassword: auth.bootstrapPrintAllowed() })}\n`);
  if (live) {
    liveConsole.startLiveConsole({
      commands: {
        health: {
          description: 'живость процесса и базы / liveness: process and database',
          run: async () => {
            const h = await health.checkHealthAsync(databaseModule.asyncDb(db), { version: CORE_VERSION });
            return [`status:   ${h.status}`, `database: ${h.database}`, `version:  ${h.version ?? '-'}`, `uptime:   ${Math.floor(h.uptime / 60)} min (${h.uptime} s)`];
          },
        },
        status: {
          description: 'адреса, память, Node / addresses, memory, Node',
          run: () => [`${scheme}://${shownHost}:${port}`, `admin:  ${scheme}://${shownHost}:${adminAddress ? adminAddress.port : port}/admin`, `memory: ${Math.round(process.memoryUsage().rss / 1048576)} MB`, `node:   ${process.version}, pid ${process.pid}`],
        },
      },
    });
  }

  // Scheduler: the same backup job the CLI's "backup run" command can
  // also trigger on demand (see bin/app.js) - one implementation, two
  // ways to invoke it.
  // lockDir: server job and CLI never overlap; catchUp: a backup missed
  // while the server was down runs once at the next start (B15).
  const jobScheduler = schedulerModule.createScheduler({
    lockDir: path.resolve(path.dirname(path.resolve(__dirname, '..', appConfig.database.file)), '.locks'),
    lastRunStore: schedulerModule.createDbLastRunStore(db),
    onError: alertSet?.alerts.onJobError,
  });
  schedulerHolder.current = jobScheduler;
  // The backup job: switched on/off and moved in the admin panel (Backups); until then the configuration decides.
  schedulerHolder.backupSchedule = schedulerModule.createScheduleSetting({
    db, scheduler: jobScheduler, key: 'backup', jobName: 'backup', handler: runBackupJob,
    defaults: { enabled: appConfig.backup.enabled, schedule: appConfig.backup.schedule },
    registerOptions: { catchUp: true },
  });
  schedulerHolder.backupSchedule.apply();
  // The check of the copies (newest local copy, a sample of the remote ones); every result goes to the audit trail.
  schedulerModule.registerBackupVerifyJob(jobScheduler, { db, backup: appConfig.backup, createAdapterFn: databaseModule.createSqliteAdapter, logger });
  // Weekly sweep of uploads no row refers to (a crash between "file written"
  // and "row written", a deleted asset). Files younger than an hour are left alone.
  jobScheduler.registerJob('uploads-gc', '30 4 * * 0', async () => {
    const referenced = (await databaseModule.asyncDb(db).all(`SELECT logo_filename AS f FROM assets WHERE logo_filename IS NOT NULL`)).map((r) => r.f);
    const result = await files.removeOrphanUploadsFrom(files.createUploadStoreFromConfig(appConfig, { localDir: ctx.uploadsDir }), referenced);
    if (result.removed > 0) logger.info('uploads-gc removed orphan files', { removed: result.removed, bytes: result.bytes });
  });
  if (appConfig.logging.auditAnchorSchedule && appConfig.logging.auditMirror !== 'off') {
    jobScheduler.registerJob('audit-anchor', appConfig.logging.auditAnchorSchedule, async () => {
      await logs.logAuditAnchor(dbAsyncOnly ? audit.anchorAsync : audit.anchor, db, logger);
    });
  }
  // Alerts: periodic diagnostics (failed checks) and audit-chain verification, plus the alert table cleanup.
  const doctorRun = () => health.runDoctor(buildDoctorCategories(ctx, () => db, { inProcess: true, logger }));
  alertSet?.alerts.watch(jobScheduler, {
    doctor: doctorRun,
    doctorSchedule: false, // registered below, so that the administrator can switch it off or move it
    auditSchedule: appConfig.alerts.auditSchedule,
  });
  if (alertSet) {
    schedulerHolder.doctorSchedule = schedulerModule.createScheduleSetting({
      db, scheduler: jobScheduler, key: 'doctor', jobName: 'alerts-doctor',
      handler: () => alertSet.alerts.checkDoctor(doctorRun),
      defaults: { enabled: appConfig.alerts.doctorSchedule !== false, schedule: appConfig.alerts.doctorSchedule || null },
    });
    schedulerHolder.doctorSchedule.apply();
  }
  // Standard housekeeping (sessions, audit rows, bans, metrics, spent tokens, finished mail): one call from the core,
  // so a forgotten line can no longer let a table grow without limit. The doctor warns if it is missing.
  schedulerModule.registerStandardJobs(jobScheduler, {
    db, logger, deviceTokens: devices, syncFeed, rateStore, sessionStore: ctx.sessionStore, bans: ctx.bans, ipBan: ctx.ipBan, metrics, emailQueue: ctx.emailQueue,
    auditRetentionDays: appConfig.audit.retentionDays, auditPersonalDataDays: appConfig.audit.personalDataDays, auditPurgeBatchSize: appConfig.audit.purgeBatchSize, auditArchiveDir: appConfig.audit.archiveDir,
    auditOffsite: ctx.auditOffsite, auditOffsiteSchedule: appConfig.audit.offsite.schedule, auditOffsiteRequired: appConfig.audit.offsite.required,
    mailKeepFinishedDays: appConfig.email.queue.keepFinishedDays,
  });
  // Schedules the administrator changed in the "Tasks" section; after every job is registered, before the start.
  schedulerHolder.taskSchedules = schedulerModule.createTaskSchedules({ db, scheduler: jobScheduler });
  if (dbAsyncOnly) await schedulerHolder.taskSchedules.applyAsync(); else schedulerHolder.taskSchedules.apply();
  // Several processes may share one database (PostgreSQL): only the leader runs the periodic jobs and the mail queue.
  const leadership = schedulerModule.createLeadership({
    db, lockFile: null, log: (m) => logger.info(`[leadership] ${m}`),
    onGain: () => { if (dbAsyncOnly) void jobScheduler.startAsync(); else jobScheduler.start(); (dbAsyncOnly ? ctx.emailQueue?.startAsync : ctx.emailQueue?.start)?.({ intervalMs: appConfig.email.queue.intervalMs }); },
    onLose: () => { ctx.emailQueue?.stop(); void jobScheduler.stop(); },
  });
  await eventBus.start();
  // A ban set or lifted in one process is seen at once by the others.
  realtime.syncCacheAcrossProcesses({ eventBus, name: 'bans', target: ctx.bans, methods: ['ban', 'lift', 'purge'], invalidate: () => ctx.bans.invalidate() });
  realtime.syncCacheAcrossProcesses({ eventBus, name: 'maintenance', target: maintenance, methods: ['enable', 'disable', 'enableAsync', 'disableAsync'], invalidate: () => maintenance.invalidate() });
  if (appConfig.server.role !== 'admin') await leadership.start(); // the panel-only process never runs the jobs

  lifecycle = http.registerGracefulShutdown(server, {
    drainTimeoutMs: appConfig.server.shutdownDrainTimeoutMs,
    // End open SSE streams first - they would otherwise keep
    // server.close() waiting until the drain timeout.
    onDrainStart: () => realtime.closeAllSseStreams(),
    onShutdown: async () => {
      await new Promise((resolve) => (redirectServer ? redirectServer.close(() => resolve(undefined)) : resolve(undefined)));
      await new Promise((resolve) => (adminListeners ? adminListeners.close().then(() => resolve(undefined)) : resolve(undefined)));
      // Wait for a running backup before the database goes away.
      await leadership.stop();
      await eventBus.stop();
      ctx.emailQueue?.stop();
      tlsReloader?.stop();
      await jobScheduler.stop();
      stopAuditMirror();
      await closeLockouts?.(); // sign-in lock-outs survive the restart (audit S-02)
      metrics.close();
      await db.close(); // PostgreSQL/MariaDB pools close asynchronously; sync SQLite returns undefined
      releaseServerLock?.();
      await logDestination?.close(); // last chance to deliver buffered log lines
    },
  });
  http.registerFatalHandlers(lifecycle, { logger });
}

// Only start listening when run as the entry point (`npm start`), not
// when a test imports createApp().
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[workshop] fatal startup error:', err);
    process.exit(1);
  });
}
