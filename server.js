// Zero-dependency static server for local development / LAN testing.
// Usage:
//   node server.js                 http://localhost:8090 (+ your Wi-Fi address for phones)
//   node server.js -p 8005         custom port   (also: --port 8005, --port=8005, PORT=8005)
//   node server.js --host 127.0.0.1   this computer only (default 0.0.0.0 = whole local network)
//   node server.js --help

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;

function parseArgs(argv) {
  const opts = { port: Number(process.env.PORT) || 8090, host: process.env.HOST || '0.0.0.0' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.includes('=') ? a.split(/=(.*)/s) : [a, undefined];
    const value = () => (inline !== undefined ? inline : argv[++i]);
    if (flag === '-p' || flag === '--port') opts.port = Number(value());
    else if (flag === '-H' || flag === '--host') opts.host = value();
    else if (flag === '-h' || flag === '--help') opts.help = true;
    else if (/^\d+$/.test(a)) opts.port = Number(a); // `node server.js 8005`
    else { console.error(`Unknown option: ${a}  (try --help)`); process.exit(1); }
  }
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) {
    console.error('Port must be a number between 1 and 65535, e.g. node server.js -p 8005');
    process.exit(1);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log(`
  Pipe Path 3D local server

  node server.js [options]

    -p, --port <n>     port to listen on (default 8090, or $PORT)
    -H, --host <addr>  address to bind (default 0.0.0.0 = reachable from phones
                       on the same Wi-Fi; use 127.0.0.1 for this computer only)
    -h, --help         show this help
`);
  process.exit(0);
}
const PORT = opts.port;
const HOST = opts.host;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }

  // Resolve inside ROOT only (blocks ../ traversal)
  let file = path.normalize(path.join(ROOT, pathname));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) {
      file = path.join(file, 'index.html');
      return send(file, req, res);
    }
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    send(file, req, res);
  });
});

function send(file, req, res) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache', // always revalidate during development
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
    log(req, 200);
  });
}

function log(req, code) {
  if (process.env.QUIET) return;
  console.log(`${new Date().toLocaleTimeString()}  ${code}  ${req.url}`);
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Try another one: node server.js -p ${PORT + 1}`);
  else if (e.code === 'EACCES') console.error(`No permission to use port ${PORT}. Pick one above 1024, e.g. node server.js -p 8005`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('\n  Pipe Path 3D is running:\n');
  console.log(`    This computer:  http://localhost:${PORT}`);
  const lan = HOST === '0.0.0.0' || HOST === '::';
  let found = false;
  if (lan) {
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      for (const a of list || []) {
        if (a.family === 'IPv4' && !a.internal) {
          console.log(`    Phone (Wi-Fi):  http://${a.address}:${PORT}   [${name}]`);
          found = true;
        }
      }
    }
  }
  if (lan && !found) console.log('    Phone (Wi-Fi):  no network found. Connect this computer to Wi-Fi.');
  if (!lan) console.log(`    (bound to ${HOST} only, so phones can't connect. Drop --host to allow it.)`);
  console.log(`
  Phone not connecting? Make sure it's on the same Wi-Fi network, and allow
  port ${PORT} through this computer's firewall (Linux: sudo ufw allow ${PORT}/tcp).
  Offline install (PWA) needs localhost or HTTPS. Over plain http://<ip> the game
  still plays, but it won't install or cache for offline use.

  Press Ctrl+C to stop.
`);
});
