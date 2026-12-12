import { AsyncLocalStorage } from 'node:async_hooks';
import { asyncDb } from './async.js';

/**
 * Side effects after COMMIT (audit B3). Something that must not happen unless the change really stays (a letter, a call to
 * another system, a notification) is registered with `afterCommit(fn)` inside `transactional(db, work)`; it runs only when
 * the outermost transaction has committed, in the order registered. If the transaction rolls back, it never runs.
 *
 *   await transactional(db, async () => {
 *     await createOrder(db, ...);
 *     afterCommit(() => mail.send(...));     // not sent if createOrder or anything after it throws
 *   });
 *
 * - A nested `transactional` is a savepoint: its callbacks join the outer list when it succeeds and are dropped when it fails.
 * - A callback that throws does not undo the change (it is already committed) and does not stop the others: the error goes to `onError`
 *   (`setAfterCommitErrorHandler`) and to the caller as an `AggregateError` only if you ask for it with `{ throwErrors: true }`.
 *   For something that must not be lost use the outbox (`outbox.enqueue` inside the transaction) instead.
 * - `afterCommit` outside `transactional` runs the callback at once: nothing is open, so there is nothing to wait for.
 */
const als = new AsyncLocalStorage();

let errorHandler = null;
export function setAfterCommitErrorHandler(fn) { errorHandler = typeof fn === 'function' ? fn : null; }

/** Is the code running inside `transactional`? */
export const inTransaction = () => als.getStore() !== undefined;

/** @param {() => any} fn */
export function afterCommit(fn) {
  if (typeof fn !== 'function') throw new TypeError('afterCommit: a function is required');
  const s = als.getStore();
  if (!s) { void Promise.resolve().then(fn).catch((err) => { try { errorHandler?.(err); } catch { /* ignore */ } }); return; }
  s.hooks.push(fn);
}

/**
 * Runs `work` in a transaction (a savepoint when already inside one) and, after the outermost COMMIT, the `afterCommit` callbacks.
 * @template T
 * @param {Record<string, any>} db
 * @param {(tx: any) => Promise<T>|T} work
 * @param {{ mode?: 'deferred'|'immediate'|'exclusive', throwErrors?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function transactional(db, work, { mode, throwErrors = false } = {}) {
  const a = asyncDb(db);
  const parent = als.getStore();
  const mine = { hooks: [] };
  const result = await a.transaction((tx) => als.run(mine, () => work(tx)), mode ? { mode } : undefined);
  if (parent) { parent.hooks.push(...mine.hooks); return result; }
  const errors = [];
  for (const fn of mine.hooks) {
    try { await fn(); } catch (err) { errors.push(err); try { errorHandler?.(err); } catch { /* ignore */ } }
  }
  if (errors.length && throwErrors) throw new AggregateError(errors, 'afterCommit callback failed');
  return result;
}
