import http from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('../dist', import.meta.url)));
const port = Number(process.env.PORT || 4175);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.zip': 'application/zip',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const isInsideRoot = (candidate) => candidate === root || candidate.startsWith(root + path.sep);

const server = http.createServer(async (req, res) => {
  const fail = (status, message) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : message);
  };
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    return fail(405, 'Method not allowed');
  }
  let requestPath;
  try { requestPath = decodeURIComponent((req.url || '/').split('?')[0]); }
  catch { return fail(400, 'Invalid URL'); }
  if (!requestPath.startsWith('/') || /[\\\0:]/.test(requestPath) || requestPath.split('/').some(part => part === '..' || part === '.')) {
    return fail(403, 'Path not allowed');
  }
  const candidate = path.resolve(root, '.' + (requestPath === '/' ? '/index.html' : requestPath));
  if (!isInsideRoot(candidate)) return fail(403, 'Path not allowed');
  try {
    const resolved = await realpath(candidate);
    if (!isInsideRoot(resolved)) return fail(403, 'Path not allowed');
    const info = await stat(resolved);
    if (!info.isFile()) return fail(404, 'Not found');
    const body = req.method === 'HEAD' ? null : await readFile(resolved);
    res.writeHead(200, {
      'Content-Type': mime[path.extname(resolved).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  } catch (error) {
    fail(error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 404 : 500, error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 'Not found' : 'Could not read file');
  }
});

server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`Cadence is ready at http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
