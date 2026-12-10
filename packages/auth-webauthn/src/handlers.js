import { establishSession as coreEstablishSession } from '@das-forge/core/http';
import { WebAuthnError } from './index.js';

const STATUS = { TOO_MANY_KEYS: 409, ALREADY_REGISTERED: 409, BAD_USER_ID: 400 };
const GENERIC = { error: 'LOGIN_FAILED', message: 'Не удалось войти с помощью ключа' };

/**
 * Plain `(req, res)` handlers (no Express import) for the browser side; mount them behind the JSON parser, the session middleware and the CSRF check:
 *   app.post('/auth/webauthn/begin', h.loginBegin); app.post('/auth/webauthn/finish', h.loginFinish);
 *   app.post('/account/webauthn/begin', h.registerBegin); app.post('/account/webauthn/finish', h.registerFinish);
 *   app.get('/account/webauthn', h.list); app.patch('/account/webauthn/:id', h.rename); app.delete('/account/webauthn/:id', h.remove);
 * Sign-in is "login name first": the key is then looked up among that user's keys. An unknown login and a user without keys get the same answer.
 * A key is one strong factor and by default asks for no second step; `requireSecondFactor: true` (off by default) with `hasSecondFactor(userId)`
 * leaves a user who has a second factor in the pending-MFA session of the core (`mfaPending`, `pendingUserId`) and answers `{ ok: true, mfaRequired: true }`.
 * @param {{ webauthn: ReturnType<typeof import('./index.js').createWebAuthn>, findUserByName: (name: string) => Promise<any|null>|any|null,
 *   getUser: (id: any) => Promise<any|null>|any|null, establishSession?: Function, afterLogin?: (req: any, user: any) => Promise<void>|void,
 *   requireSecondFactor?: boolean, hasSecondFactor?: (userId: any) => Promise<boolean>|boolean, pendingTtlMs?: number }} o
 */
export function createWebauthnHandlers(o) {
  if (!o?.webauthn || typeof o.findUserByName !== 'function' || typeof o.getUser !== 'function') throw new TypeError('createWebauthnHandlers: webauthn, findUserByName and getUser are required');
  const establish = o.establishSession ?? coreEstablishSession;
  const send = (res, status, body) => res.status(status).json(body);
  const fail = (res, err, generic) => {
    if (!(err instanceof WebAuthnError)) return send(res, 500, { error: 'internal' });
    if (generic) return send(res, 401, GENERIC);
    return send(res, STATUS[err.code] ?? 400, { error: err.code, message: err.message });
  };
  const str = (v, max = 200) => (typeof v === 'string' && v.length <= max ? v : '');
  const who = (u) => ({ id: u.id, name: String(u.username ?? u.name ?? u.id), displayName: u.displayName ?? undefined });
  const me = async (req) => { const id = req.session?.userId; return id == null ? null : await o.getUser(id); };

  return {
    async registerBegin(req, res) { const u = await me(req); if (!u) return send(res, 401, { error: 'UNAUTHORIZED' }); try { return send(res, 200, await o.webauthn.registrationOptions(who(u), { discoverable: req.body?.passkey === true })); } catch (e) { return fail(res, e, false); } },
    async registerFinish(req, res) {
      const u = await me(req); if (!u) return send(res, 401, { error: 'UNAUTHORIZED' });
      try { return send(res, 200, await o.webauthn.finishRegistration(who(u), str(req.body?.challengeId), req.body?.response, { name: str(req.body?.name, 80) || null })); } catch (e) { return fail(res, e, false); }
    },
    async loginBegin(req, res) {
      try {
        if (!str(req.body?.username, 120)) return send(res, 200, await o.webauthn.discoverableOptions()); // passkey: no login name
        const u = await o.findUserByName(str(req.body?.username, 120)); if (!u) return send(res, 401, GENERIC);
        return send(res, 200, await o.webauthn.authenticationOptions(who(u)));
      } catch (e) { return fail(res, e, true); }
    },
    async loginFinish(req, res) {
      try {
        let u0;
        if (!str(req.body?.username, 120)) {
          const d = await o.webauthn.finishDiscoverable(str(req.body?.challengeId), req.body?.response);
          u0 = { id: d.userId };
        } else {
          u0 = await o.findUserByName(str(req.body?.username, 120)); if (!u0) return send(res, 401, GENERIC);
          await o.webauthn.finishAuthentication(who(u0), str(req.body?.challengeId), req.body?.response);
        }
        const user = await o.getUser(u0.id); if (!user) return send(res, 401, GENERIC);
        const uid = user.id ?? u0.id;
        await o.afterLogin?.(req, user);
        if (o.requireSecondFactor && typeof o.hasSecondFactor === 'function' && await o.hasSecondFactor(uid)) {
          await establish(req, { data: { mfaPending: true, pendingUserId: uid, via: 'webauthn' }, maxAgeMs: o.pendingTtlMs ?? 300_000 });
          return send(res, 200, { ok: true, mfaRequired: true });
        }
        await establish(req, { userId: uid, user, data: { via: 'webauthn' } });
        return send(res, 200, { ok: true });
      } catch (e) { return fail(res, e, true); }
    },
    async list(req, res) { const u = await me(req); return u ? send(res, 200, { items: await o.webauthn.list(u.id) }) : send(res, 401, { error: 'UNAUTHORIZED' }); },
    async rename(req, res) { const u = await me(req); if (!u) return send(res, 401, { error: 'UNAUTHORIZED' }); return send(res, 200, { renamed: await o.webauthn.rename(u.id, String(req.params?.id ?? ''), str(req.body?.name, 80)) }); },
    async remove(req, res) { const u = await me(req); if (!u) return send(res, 401, { error: 'UNAUTHORIZED' }); return send(res, 200, { removed: await o.webauthn.remove(u.id, String(req.params?.id ?? '')) }); },
  };
}
