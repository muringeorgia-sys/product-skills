#!/usr/bin/env node
// Локальный сервер для проверки прототипа в Playwright CLI (он не открывает file://).
//
//   node serve.cjs <папка> [--port 8780] [--idle 20]
//
// Слушает только 127.0.0.1. Печатает адрес и сам выключается после --idle минут без запросов
// (по умолчанию 20), поэтому гасить вручную не нужно. Запускать в фоне.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const root = path.resolve(argv.find(a => !a.startsWith('--') && !['--port', '--idle'].includes(argv[argv.indexOf(a) - 1])) || '.');
const idleMs = Number(opt('idle', 20)) * 60000;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };

let timer;
const touch = () => { clearTimeout(timer); timer = setTimeout(() => { console.log('простой ' + idleMs / 60000 + ' мин — выключаюсь'); process.exit(0); }, idleMs); };

const server = http.createServer((req, res) => {
  touch();
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  const file = path.join(root, rel.endsWith('/') ? rel + 'index.html' : rel);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});

const tryListen = port => {
  server.once('error', e => { if (e.code === 'EADDRINUSE' && port < 8899) tryListen(port + 1); else { console.error(e.message); process.exit(1); } });
  server.listen(port, '127.0.0.1', () => { console.log('http://127.0.0.1:' + port + '/  ←  ' + root); touch(); });
};
tryListen(Number(opt('port', 8780)));
