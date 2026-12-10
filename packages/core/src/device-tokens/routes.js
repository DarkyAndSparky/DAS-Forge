import { z } from 'zod';
import { validateBody } from '../http/validation-middleware.js';
import { sendError } from '../http/respond.js';

const Name = z.string().trim().max(80).optional();
const StartSchema = z.object({ name: Name, platform: z.string().trim().max(30).optional() }).strict();
const PollSchema = z.object({ requestId: z.string().min(1).max(64), deviceSecret: z.string().min(1).max(100) }).strict();
const RedeemSchema = z.object({ code: z.string().min(8).max(64), name: Name, platform: z.string().trim().max(30).optional() }).strict();
const ApproveSchema = z.object({ code: z.string().min(8).max(16), approve: z.boolean().default(true) }).strict();

const RefreshSchema = z.object({ refreshToken: z.string().min(1).max(100) }).strict();
const ERRORS = { INVALID_REFRESH: 401, DEVICE_FROZEN: 403, QUOTA_EXCEEDED: 403, TOO_MANY_REQUESTS: 429, TOO_MANY_TRIES: 429, NOT_FOUND: 404, NOT_ALLOWED: 403 };

/**
 * The routes a device application calls (JSON):
 *
 *  - `POST {base}/start`    `{name?, platform?}` -> `{requestId, userCode, deviceSecret, expiresAt, pollIntervalMs}`  (public: show `userCode`)
 *  - `POST {base}/poll`     `{requestId, deviceSecret}` -> `{status: pending|denied|expired|unknown}` or `{status:'approved', token, expiresAt}` (public, token once)
 *  - `POST {base}/redeem`   `{code, name?, platform?}` -> `{token, expiresAt}` (public: the code comes from an administrator's QR)
 *  - `POST {base}/refresh`  `{refreshToken}` -> `{token, expiresAt, refreshToken, refreshExpiresAt}` (public; only with `refreshTokens: true`; the old refresh token dies, a reused one revokes the device)
 *  - `GET  {base}/request?code=ABCD-2345` -> what is asking (signed in)
 *  - `POST {base}/approve`  `{code, approve?: true}` (signed in, by session or token)
 *  - `GET  {base}/me`       -> `{user, device}`;  `POST {base}/logout` revokes the calling device's own token
 *
 * The public routes (start, poll, redeem, refresh) are for programs that have no cookie and may send a foreign `Origin` (a desktop webview): list them in
 * `csrfProtection({ exemptPaths })`. Give them a rate limiter (`limiter`, e.g. `http.createRateLimiter(...)`); a code can be guessed otherwise.
 * `bearerAuth` must be mounted before these routes and before `csrfProtection`.
 *
 * @param {{ app: object, deviceTokens: object, requireAuth: Function, basePath?: string, limiter?: Function, api?: object }} o  `api`: a `createApiDescription()`; the routes describe themselves in it
 */
export function mountDeviceRoutes({ app, deviceTokens, requireAuth, basePath = '/device', limiter = (_req, _res, next) => next(), api = null }) {
  const fail = (req, res, err) => {
    const status = ERRORS[err?.code];
    if (!status) throw err;
    return sendError(req, res, status, { error: err.code, fields: [] });
  };
  const ip = (req) => req.ip ?? null;
  const ua = (req) => req.get?.('user-agent') ?? req.headers?.['user-agent'] ?? null;
  const me = (req) => ({ id: req.user.id, username: req.user.username, role: req.user.role });

  if (api) describeDeviceRoutes(api, basePath);

  app.post(`${basePath}/start`, limiter, validateBody(StartSchema), async (req, res, next) => {
    try { res.status(201).json(await deviceTokens.startApproval({ ...req.body, ip: ip(req), userAgent: ua(req) })); } catch (e) { try { fail(req, res, e); } catch (x) { next(x); } }
  });
  app.post(`${basePath}/poll`, limiter, validateBody(PollSchema), async (req, res, next) => {
    try { res.json(await deviceTokens.pollApproval(req.body.requestId, req.body.deviceSecret, { ip: ip(req) })); } catch (e) { next(e); }
  });
  app.post(`${basePath}/redeem`, limiter, validateBody(RedeemSchema), async (req, res, next) => {
    try { const { token, expiresAt, refreshToken, refreshExpiresAt } = await deviceTokens.redeemPairing(req.body.code, { name: req.body.name, platform: req.body.platform, ip: ip(req), userAgent: ua(req) }); const out = { token, expiresAt }; if (refreshToken) Object.assign(out, { refreshToken, refreshExpiresAt }); res.json(out); } catch (e) { try { fail(req, res, e); } catch (x) { next(x); } }
  });

  app.post(`${basePath}/refresh`, limiter, validateBody(RefreshSchema), async (req, res, next) => {
    try { res.json(await deviceTokens.refresh(req.body.refreshToken, { ip: ip(req) })); } catch (e) { try { fail(req, res, e); } catch (x) { next(x); } }
  });

  app.get(`${basePath}/request`, requireAuth(), async (req, res, next) => {
    try {
      const found = await deviceTokens.describeRequest(String(req.query?.code ?? '').slice(0, 20), { approverKey: req.user.id });
      if (!found) return sendError(req, res, 404, { error: 'NOT_FOUND', fields: [] });
      res.json(found);
    } catch (e) { try { fail(req, res, e); } catch (x) { next(x); } }
  });
  app.post(`${basePath}/approve`, requireAuth(), validateBody(ApproveSchema), async (req, res, next) => {
    try { res.json(await deviceTokens.approve(req.body.code, { approver: me(req), approve: req.body.approve, ip: ip(req) })); } catch (e) { try { fail(req, res, e); } catch (x) { next(x); } }
  });

  app.get(`${basePath}/me`, requireAuth(), (req, res) => {
    res.json({ user: me(req), device: req.deviceToken ? { id: req.deviceToken.id, name: req.deviceToken.name, platform: req.deviceToken.platform, expiresAt: req.deviceToken.expiresAt } : null });
  });
  app.post(`${basePath}/logout`, requireAuth(), async (req, res, next) => {
    try {
      if (!req.deviceToken) return sendError(req, res, 400, { error: 'NOT_A_DEVICE', fields: [] });
      await deviceTokens.revoke({ id: req.deviceToken.id, userId: req.user.id, actor: req.user.username, ip: ip(req) });
      res.status(204).end();
    } catch (e) { next(e); }
  });
}

const Err = (d) => ({ description: d, schema: z.object({ error: z.string(), fields: z.array(z.any()).optional() }) });
function describeDeviceRoutes(api, b) {
  const tag = ['devices'];
  api.route({ method: 'post', path: `${b}/start`, tags: tag, auth: 'public', summary: 'A new device asks to be let in; shows the code to the person', body: StartSchema,
    responses: { 201: { description: 'Request created', schema: z.object({ requestId: z.string(), userCode: z.string(), deviceSecret: z.string(), expiresAt: z.number(), pollIntervalMs: z.number() }) }, 429: Err('Too many open requests from this address') } });
  api.route({ method: 'post', path: `${b}/poll`, tags: tag, auth: 'public', summary: 'The new device asks whether it was let in; the token comes once', body: PollSchema,
    responses: { 200: { description: 'State of the request', schema: z.object({ status: z.enum(['pending', 'approved', 'denied', 'expired', 'unknown']), token: z.string().optional(), expiresAt: z.number().optional(), refreshToken: z.string().optional(), refreshExpiresAt: z.number().optional() }) } } });
  api.route({ method: 'post', path: `${b}/redeem`, tags: tag, auth: 'public', summary: 'Exchange the one-time code of an administrator\'s QR for a token', body: RedeemSchema,
    responses: { 200: { description: 'Token', schema: z.object({ token: z.string(), expiresAt: z.number(), refreshToken: z.string().optional(), refreshExpiresAt: z.number().optional() }) }, 404: Err('Unknown, used or expired code'), 429: Err('Too many attempts') } });
  api.route({ method: 'post', path: `${b}/refresh`, tags: tag, auth: 'public', summary: 'Exchange a refresh token for a new access token and a new refresh token (the old one dies)', body: RefreshSchema,
    responses: { 200: { description: 'New pair', schema: z.object({ token: z.string(), expiresAt: z.number(), refreshToken: z.string(), refreshExpiresAt: z.number() }) }, 401: Err('Unknown, expired or already used refresh token (a used one revokes the device)'), 403: Err('The device is frozen or over its quota'), 429: Err('Too many attempts') } });
  api.route({ method: 'get', path: `${b}/request`, tags: tag, auth: 'either', summary: 'What device asks for this code (before approving)', query: { code: { description: 'Code shown on the new device', required: true } },
    responses: { 200: { description: 'The asking device', schema: z.object({ name: z.string().nullable(), platform: z.string().nullable(), ip: z.string().nullable(), askedAt: z.number(), expiresAt: z.number() }) }, 404: Err('No open request') } });
  api.route({ method: 'post', path: `${b}/approve`, tags: tag, auth: 'either', summary: 'Approve or deny a new device (the signed-in person)', body: ApproveSchema,
    responses: { 200: { description: 'Decision recorded', schema: z.object({ approved: z.boolean() }) }, 403: Err('This account may not approve devices'), 404: Err('No open request') } });
  api.route({ method: 'get', path: `${b}/me`, tags: tag, auth: 'either', summary: 'Who is calling and from which device',
    responses: { 200: { description: 'The caller', schema: z.object({ user: z.object({ id: z.number(), username: z.string(), role: z.string() }), device: z.object({ id: z.number(), name: z.string().nullable(), platform: z.string().nullable(), expiresAt: z.number() }).nullable() }) } } });
  api.route({ method: 'post', path: `${b}/logout`, tags: tag, auth: 'bearer', summary: 'Revoke the token of the calling device', responses: { 204: { description: 'Revoked' }, 400: Err('The call was not made with a device token') } });
}
