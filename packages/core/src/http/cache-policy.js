/**
 * A default `Cache-Control` for every response that does not set its own (RFC 9111).
 *
 *   - a file whose name carries a content hash (`app.3f9a1c7e.js`, `theme.ab12cd34.css`) is `public, max-age=31536000, immutable`;
 *   - everything else (pages, API answers, errors) is `no-store`: a shared cache or the back button must not keep data that depends on who is signed in.
 *
 * A handler (or `express.static`, the media and theme routes, the admin) that sets `Cache-Control` itself is left alone: the default is applied
 * when the headers are written, only if nothing set the header by then. Mount it right after `securityHeaders()`.
 *
 * @param {object} [opts]
 * @param {RegExp} [opts.hashedPattern] - paths that are safe to keep for a year (default: `name.<8+ hex>.ext`)
 * @param {string} [opts.immutable]
 * @param {string} [opts.fallback]
 * @returns {import('express').RequestHandler}
 */
export function cachePolicy({ hashedPattern = /\.[0-9a-f]{8,}\.[a-z0-9]+$/i, immutable = 'public, max-age=31536000, immutable', fallback = 'no-store' } = {}) {
  return (req, res, next) => {
    const writeHead = res.writeHead;
    res.writeHead = function patched(...args) {
      res.writeHead = writeHead;
      if (!res.getHeader('Cache-Control') && !args.some((a) => a && typeof a === 'object' && Object.keys(a).some((k) => k.toLowerCase() === 'cache-control'))) {
        const hashed = (req.method === 'GET' || req.method === 'HEAD') && res.statusCode >= 200 && res.statusCode < 300 && hashedPattern.test(String(req.path ?? ''));
        res.setHeader('Cache-Control', hashed ? immutable : fallback);
      }
      return writeHead.apply(this, args);
    };
    next();
  };
}
