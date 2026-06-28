const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 5500;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, '..', 'HelpText', 'HelpText');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'text/plain; charset=utf-8' });
  res.end(body);
}

// Resolves a path under `base` and rejects anything that escapes it (path traversal guard).
function safeJoin(base, relPath) {
  const target = path.normalize(path.join(base, relPath));
  if (!target.startsWith(base)) return null;
  return target;
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, 'http://localhost');
  let pathname = decodeURIComponent(parsed.pathname);
  if (pathname === '/') pathname = '/index.html';

  if (pathname.startsWith('/data/')) {
    const rel = pathname.slice('/data/'.length);
    const filePath = safeJoin(DATA_DIR, rel);
    if (!filePath || !filePath.toLowerCase().endsWith('.xml') || !fs.existsSync(filePath)) {
      return send(res, 404, 'Not found');
    }
    return fs.readFile(filePath, (err, data) => {
      if (err) return send(res, 500, 'Error reading file');
      send(res, 200, data, MIME['.xml']);
    });
  }

  const filePath = safeJoin(PUBLIC_DIR, pathname);
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return send(res, 404, 'Not found');
  }
  const ext = path.extname(filePath).toLowerCase();
  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 500, 'Error reading file');
    send(res, 200, data, MIME[ext] || 'application/octet-stream');
  });
});

server.listen(PORT, () => {
  console.log(`T24 Help Browser running at http://localhost:${PORT}`);
});
