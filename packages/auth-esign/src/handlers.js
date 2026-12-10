import { establishSession as coreEstablishSession } from '@das-forge/core/http';
import { EsignError } from './errors.js';

const STATUS = { BUSY: 429, ALREADY_BOUND: 409, TOO_MANY: 409, BAD_SIGNATURE: 400 };
/** What the browser may learn: the cause of a refused sign-in is not spelled out (no "is this certificate known here"). */
const PUBLIC_LOGIN_ERRORS = new Set(['BUSY', 'BAD_SIGNATURE']);

/**
 * Plain `(req, res)` handlers (no Express import) for the browser side. Mount them behind the app's JSON parser, session middleware and CSRF check:
 *   app.post('/auth/esign/begin', h.begin); app.post('/auth/esign/login', h.login);
 *   app.post('/account/esign', h.bind); app.get('/account/esign', h.list); app.delete('/account/esign/:id', h.unbind);
 * The challenge is tied to the browser session (a signature obtained in another browser does not work). Signing in by a certificate is one strong
 * factor and by default does NOT ask for a second step. With `requireSecondFactor: true` (off by default) a user who has a second factor
 * (`hasSecondFactor(userId)`, e.g. an active TOTP) gets the same pending session as after a password (`mfaPending`, `pendingUserId`) and
 * finishes on the app's own `/login/totp`; the answer is `{ ok: true, mfaRequired: true }`. A user without a factor signs in at once, as after a password.
 * @param {{ esign: ReturnType<typeof import('./index.js').createEsignAuth>, getUser: (userId: string) => Promise<any|null>|any|null,
 *   establishSession?: Function, afterLogin?: (req: any, user: any) => Promise<void>|void,
 *   requireSecondFactor?: boolean, hasSecondFactor?: (userId: string) => Promise<boolean>|boolean, pendingTtlMs?: number }} o
 */
export function createEsignHandlers(o) {
  if (!o?.esign || typeof o.getUser !== 'function') throw new TypeError('createEsignHandlers: esign and getUser are required');
  const establish = o.establishSession ?? coreEstablishSession;
  const send = (res, status, body) => res.status(status).json(body);
  const fail = (res, err, generic) => {
    if (!(err instanceof EsignError)) return send(res, 500, { error: 'internal' });
    if (generic && !PUBLIC_LOGIN_ERRORS.has(err.code)) return send(res, 401, { error: 'LOGIN_FAILED', message: 'Не удалось войти по сертификату' });
    return send(res, STATUS[err.code] ?? 400, { error: err.code, message: err.message });
  };
  const ctx = (req) => req.sessionID;
  const meta = (req) => ({ host: req.hostname ?? undefined, ip: req.ip ?? undefined });
  const strs = (req, ...k) => k.map((x) => (typeof req.body?.[x] === 'string' ? req.body[x] : ''));

  return {
    async begin(req, res) {
      if (!req.session) return send(res, 500, { error: 'no session' });
      try { req.session.esign = 1; const c = await o.esign.begin({ context: ctx(req) }); return send(res, 200, c); } catch (e) { return fail(res, e, true); }
    },
    async login(req, res) {
      const [challengeId, signature] = strs(req, 'challengeId', 'signature');
      try {
        const identity = await o.esign.verify(challengeId, signature, { context: ctx(req), meta: meta(req) });
        const { userId, bindingId } = await o.esign.login(identity);
        const user = await o.getUser(userId);
        if (!user) return send(res, 401, { error: 'LOGIN_FAILED', message: 'Не удалось войти по сертификату' });
        const uid = user.id ?? userId; // the application's own id type (a number in the core's users table); bindings keep it as text
        await o.afterLogin?.(req, user);
        if (o.requireSecondFactor && typeof o.hasSecondFactor === 'function' && await o.hasSecondFactor(uid)) {
          await establish(req, { data: { mfaPending: true, pendingUserId: uid, via: 'esign', esignBinding: bindingId }, maxAgeMs: o.pendingTtlMs ?? 300_000 });
          return send(res, 200, { ok: true, mfaRequired: true });
        }
        await establish(req, { userId: uid, user, data: { via: 'esign', esignBinding: bindingId } });
        return send(res, 200, { ok: true });
      } catch (e) { return fail(res, e, true); }
    },
    async bind(req, res) {
      const userId = req.session?.userId; if (!userId) return send(res, 401, { error: 'UNAUTHORIZED' });
      const [challengeId, signature] = strs(req, 'challengeId', 'signature');
      try { const id = await o.esign.verify(challengeId, signature, { context: ctx(req), meta: meta(req) }); return send(res, 200, { id: await o.esign.bind(userId, id) }); } catch (e) { return fail(res, e, false); }
    },
    async list(req, res) { const u = req.session?.userId; return u ? send(res, 200, { items: await o.esign.list(u) }) : send(res, 401, { error: 'UNAUTHORIZED' }); },
    async unbind(req, res) { const u = req.session?.userId; if (!u) return send(res, 401, { error: 'UNAUTHORIZED' }); return send(res, 200, { removed: await o.esign.unbind(u, String(req.params?.id ?? '')) }); },
  };
}
