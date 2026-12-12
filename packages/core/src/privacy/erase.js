const VALID_MODES = new Set(['anonymize', 'delete']);

/**
 * §4.5k's `privacy.eraseUserData(userId, { mode })`. Defaults to
 * `'anonymize'`, NEVER `'delete'` - "потому что audit log обязан
 * сохранять целостность истории событий... жёсткое удаление сломало бы
 * аудит". `'delete'` must be passed explicitly by the caller (the CLI
 * command and any future admin-panel button both require their own
 * explicit confirmation before ever reaching this function with
 * `mode: 'delete'` - this function itself does not re-confirm, it
 * trusts the caller already did).
 *
 * Every registered module's `dataSubject.erase(userId, { mode })` runs
 * BEFORE the user record itself is touched - a module's own erase
 * might reasonably need to read the still-intact user record (e.g. to
 * log which org the now-erased assets belonged to), so core/privacy
 * doesn't anonymize/delete the account out from under it first.
 *
 * @param {object} opts
 * @param {Record<string, any>} opts.db
 * @param {(db, id:number) => object|null} opts.findUserByIdFn - core/auth's findUserById
 * @param {(db, id:number) => object|null} opts.anonymizeUserFn - core/auth's anonymizeUser
 * @param {(db, id:number) => boolean} opts.deleteUserFn - core/auth's deleteUser
 * @param {{getDataSubjectHandlers: () => Array}} opts.moduleRegistry
 * @param {number} opts.userId
 * @param {'anonymize'|'delete'} [opts.mode='anonymize']
 * @param {(db, entry:object) => void} [opts.auditLogFn]
 * @param {(db, opts:{usernames:string[]}) => object} [opts.eraseAuditSubjectsFn] - core/audit's eraseSubjects:
 *   deletes the login/IP pseudonym mappings so the (append-only) audit trail no longer identifies the person
 * @param {{record: Function}} [opts.erasureLedger] - createErasureLedger(): remembers the erase outside the database so a
 *   later `backup restore` can re-apply it (audit F08)
 * @param {string|null} [opts.actor]
 * @param {{begin: Function, update: Function, get: Function}} [opts.operations] - createErasureOperations(): keeps the state of each erase
 * @param {number} [opts.resumeId] - finish an earlier `partial`/`failed` erase: only the parts not done yet run
 */
export async function eraseUserData({
  db,
  findUserByIdFn,
  anonymizeUserFn,
  deleteUserFn,
  moduleRegistry,
  userId: userIdIn,
  mode: modeIn = 'anonymize',
  auditLogFn,
  eraseAuditSubjectsFn,
  erasureLedger,
  operations,
  resumeId,
  actor = null,
}) {
  let userId = userIdIn;
  let mode = modeIn;
  /** @type {Record<string, string>} part name -> 'ok' | 'error: ...' */
  let parts = {};
  let username;
  let opId = null;

  if (resumeId != null) {
    if (!operations) throw new Error('eraseUserData: resume needs the operations register');
    const op = await operations.get(resumeId);
    if (!op) throw new Error(`No erasure operation with id ${resumeId}`);
    if (op.state === 'completed') throw new Error(`Erasure operation ${resumeId} is already completed`);
    opId = op.id; userId = op.userId; mode = op.mode; username = op.username; parts = { ...(op.details?.parts ?? {}) };
  }
  if (!VALID_MODES.has(mode)) {
    throw new TypeError(`eraseUserData: mode must be 'anonymize' or 'delete', got: ${mode}`);
  }

  let user = await findUserByIdFn(db, userId); // sync (SQLite) or async (PostgreSQL/MariaDB) callbacks both work
  if (resumeId == null) {
    if (!user) throw new Error(`No user with id ${userId}`);
    username = user.username;
    if (operations) opId = await operations.begin({ userId, username, mode, actor });
  }
  const save = (state) => (operations && opId != null ? operations.update(opId, { state, details: { parts } }) : undefined);
  const todo = (name) => parts[name] !== 'ok';

  const requiredFailed = [];
  const optionalFailed = [];
  const moduleResults = {};
  // Every registered module's erase runs BEFORE the account is touched (it may need the intact record).
  // A failing module is recorded and does not stop the others.
  for (const handler of moduleRegistry.getDataSubjectHandlers()) {
    const name = `module:${handler.moduleId}`;
    if (todo(name)) {
      try {
        await handler.erase(userId, { mode });
        parts[name] = 'ok';
      } catch (err) {
        parts[name] = `error: ${err.message}`;
      }
      await save('pending');
    }
    moduleResults[handler.moduleId] = parts[name];
    if (parts[name] !== 'ok') (handler.required === false ? optionalFailed : requiredFailed).push(handler.moduleId);
  }

  // Before the account changes: the audit trail knows the person by this login.
  let auditSubjects = null;
  if (eraseAuditSubjectsFn) {
    if (todo('audit-subjects')) {
      try {
        auditSubjects = await eraseAuditSubjectsFn(db, { usernames: [username].filter(Boolean) });
        parts['audit-subjects'] = 'ok';
      } catch (err) {
        parts['audit-subjects'] = `error: ${err.message}`;
      }
      await save('pending');
    }
    if (parts['audit-subjects'] !== 'ok') { auditSubjects = parts['audit-subjects']; requiredFailed.push('audit-subjects'); }
  }

  let erased = parts.account === 'ok';
  if (!erased) {
    user = user ?? (await findUserByIdFn(db, userId));
    // On resume of a `delete` the account may already be gone: that part is done.
    erased = mode === 'delete'
      ? (user ? Boolean(await deleteUserFn(db, userId)) : resumeId != null)
      : Boolean(await anonymizeUserFn(db, userId));
    parts.account = erased ? 'ok' : 'error: account not erased';
  }
  if (!erased) requiredFailed.push('account');
  // The ledger lets a later `backup restore` erase the person again. If it cannot be written the erase is only
  // `partial`: the next `--resume` tries the ledger again.
  if (erased && erasureLedger) {
    if (todo('ledger')) {
      try { erasureLedger.record({ userId, username, mode }); parts.ledger = 'ok'; } catch (err) { parts.ledger = `error: ${err.message}`; }
      await save('pending');
    }
    if (parts.ledger !== 'ok') requiredFailed.push('ledger');
  }
  // completed: every required part succeeded; partial: the account is gone but something required is left; failed: the account is intact
  let state = requiredFailed.length === 0 ? 'completed' : erased ? 'partial' : 'failed';

  if (auditLogFn) {
    // `privacy.erase` is a critical audit entry: an erase without its entry is not complete. If the entry cannot be
    // written the erase is `partial` (part `audit`) and `--resume` writes it.
    if (todo('audit')) {
      try {
        await auditLogFn(db, {
          actor,
          action: 'privacy.erase',
          entity: 'user',
          entityId: userId,
          result: state === 'completed' ? 'success' : state === 'partial' ? 'partial' : 'failure',
          meta: { mode, state, operationId: opId, moduleResults, auditSubjects, missing: requiredFailed },
        });
        parts.audit = 'ok';
      } catch (err) {
        parts.audit = `error: ${err.message}`;
      }
    }
    if (parts.audit !== 'ok') { requiredFailed.push('audit'); if (state === 'completed') state = 'partial'; }
  }
  await save(state);

  return { erasedAt: new Date().toISOString(), userId, mode, operationId: opId, accountErased: erased, state, missing: requiredFailed, optionalFailed, moduleResults, auditSubjects };
}
