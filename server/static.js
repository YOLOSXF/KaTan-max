// Static delivery for both compiled Vue assets and Node SEA embedded assets.
import { existsSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';

const compress = promisify(gzip);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
};
const within = (root, file) => file === root || file.startsWith(root + path.sep);
const digest = data => createHash('sha256').update(data).digest('base64url');

function acceptsGzip(value = '') {
  const encodings = String(value).toLowerCase().split(',').map(item => {
    const [name, ...params] = item.trim().split(';');
    const quality = params.find(p => p.trim().startsWith('q='));
    return [name, quality === undefined ? 1 : Number(quality.trim().slice(2))];
  });
  const explicit = encodings.find(([name]) => name === 'gzip');
  return (explicit || encodings.find(([name]) => name === '*'))?.[1] > 0;
}

export function selectStaticRoot(base, isSea) {
  // A neighbouring source build must never shadow SEA overrides or embedded files.
  const compiled = path.resolve(base, 'dist/client');
  if (!isSea && existsSync(path.join(compiled, 'index.html'))) return compiled;
  return path.resolve(base, 'public');
}

export function createStaticHandler({ root, embeddedAssets = {} }) {
  const base = path.resolve(root);
  // Only compressed text is cached, capped at 32 entries and 1 MB per source.
  const compressed = new Map();
  return async function serveStatic(req, res) {
    const end = (status, text = '', headers = {}) => {
      res.writeHead(status, { ...securityHeaders, 'Cache-Control': 'no-store', ...headers });
      res.end(req.method === 'HEAD' ? undefined : text);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'method not allowed', { Allow: 'GET, HEAD' });
    let url;
    try { url = decodeURIComponent((req.url || '/').split('?')[0]); }
    catch { return end(400, 'bad request'); }
    if (!url.startsWith('/') || url.includes('\0')) return end(400, 'bad request');
    if (url === '/') url = '/index.html';
    const file = path.resolve(base, '.' + url);
    if (!within(base, file)) return end(403, 'forbidden');
    let data;
    try {
      const actual = await realpath(file);
      const actualBase = await realpath(base);
      if (!within(actualBase, actual)) return end(403, 'forbidden');
      if (!(await stat(actual)).isFile()) return end(404, 'not found');
      data = await readFile(actual);
    } catch (err) {
      if (!['ENOENT', 'ENOTDIR'].includes(err.code)) return end(404, 'not found');
      const relative = path.relative(base, file).split(path.sep).join('/');
      data = embeddedAssets['public/' + relative];
      if (data === undefined) return end(404, 'not found');
      if (!Buffer.isBuffer(data)) data = Buffer.from(data);
    }
    const extension = path.extname(file);
    const type = MIME[extension] || 'application/octet-stream';
    const text = ['.html', '.js', '.css', '.json', '.svg'].includes(extension);
    const sourceHash = digest(data);
    let encoded = false;
    try {
      if (text && data.length >= 1024 && acceptsGzip(req.headers['accept-encoding'])) {
        let entry = compressed.get(file);
        if (!entry || entry.hash !== sourceHash) {
          entry = { hash: sourceHash, data: await compress(data) };
          if (data.length <= 1024 * 1024) {
            if (compressed.size >= 32) compressed.delete(compressed.keys().next().value);
            compressed.set(file, entry);
          }
        }
        data = entry.data; encoded = true;
      }
    } catch { return end(500, 'asset encoding failed'); }
    const etag = '"' + (encoded ? digest(data) : sourceHash) + '"';
    const hashed = /(?:^|\/)assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2)$/.test(url);
    const headers = {
      ...securityHeaders, 'Content-Type': type, ETag: etag,
      'Cache-Control': extension === '.html' ? 'no-store' : hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(text ? { Vary: 'Accept-Encoding' } : {}),
      ...(encoded ? { 'Content-Encoding': 'gzip' } : {}),
    };
    const validators = String(req.headers['if-none-match'] || '').split(',').map(x => x.trim().replace(/^W\//, ''));
    if (validators.includes(etag) || validators.includes('*')) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, { ...headers, 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  };
}
