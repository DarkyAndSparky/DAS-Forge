// Shared layer of the office-format readers: bounded archive access, the strict XML scanner and the common error.
// Used by the core's `documents` module and by the `@das-forge/spreadsheets` package.
export * from './errors.js';
export * from './zip-backend.js';
export * from './xml.js';
