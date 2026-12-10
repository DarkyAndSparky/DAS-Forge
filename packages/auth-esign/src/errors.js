export class EsignError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.name = 'EsignError'; this.code = code; }
}
