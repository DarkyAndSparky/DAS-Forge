export const CACHE_CHANNEL = 'das:cache';

/**
 * Keeps an in-memory cache right across processes: when one of `methods` of `target` has run (a ban was lifted, a setting
 * saved), every process - this one included - is told to call `invalidate(name)`. Needs a bus from `createSharedEventBus`
 * to reach other processes; with the plain bus it still works inside one process.
 *
 * @param {object} o
 * @param {{publish: Function, subscribe: Function}} o.eventBus
 * @param {string} o.name - the cache's name, e.g. "bans"
 * @param {Record<string, any>} o.target - the object whose methods change what the cache holds (they are wrapped in place)
 * @param {string[]} o.methods - names of those methods; sync or async ones both work
 * @param {() => void} o.invalidate - drops the cache of THIS process
 * @returns {() => void} unsubscribe
 */
export function syncCacheAcrossProcesses({ eventBus, name, target, methods, invalidate }) {
  const announce = () => { try { eventBus.publish(CACHE_CHANNEL, { name }); } catch { /* a missed broadcast only delays freshness */ } };
  for (const m of methods) {
    const original = target[m];
    if (typeof original !== 'function') throw new TypeError(`syncCacheAcrossProcesses: ${name}.${m} is not a function`);
    target[m] = (...args) => {
      const r = original.apply(target, args);
      if (r && typeof r.then === 'function') return r.then((v) => { announce(); return v; });
      announce();
      return r;
    };
  }
  return eventBus.subscribe(CACHE_CHANNEL, (e) => { if (e?.name === name) invalidate(); });
}
