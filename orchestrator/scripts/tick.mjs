#!/usr/bin/env node
// Тик для автоматизации bb: 1) pick.mjs orchestrator --json — пишет снимок Usage 4 (usage-last.json, usage-log.jsonl);
// код 2 («ждать») — не ошибка; 2) capacity.json нет или старше 20 ч — calibrate.mjs.
// Успех — без вывода, код 0. Сбой запуска или калибровки — одна строка в stderr, код 1. Без зависимостей, из любой папки.
// TICK_PICK, TICK_CALIBRATE, TICK_STATE_DIR — только для тестов.
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PICK = process.env.TICK_PICK || join(HERE, 'pick.mjs');
const CALIBRATE = process.env.TICK_CALIBRATE || join(HERE, 'calibrate.mjs');
const STATE = process.env.TICK_STATE_DIR || join(homedir(), '.claude', 'hooks', 'orchestrator', 'state');
const CAPACITY_MAX_AGE_MS = 20 * 3600000;

const short = (s) => String(s || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 200) || '';
function run(file, args, timeout) {
  const r = spawnSync(process.execPath, [file, ...args], { cwd: HERE, encoding: 'utf8', timeout, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return { code: r.status, error: r.error ? (r.error.code || r.error.message) : null, stderr: short(r.stderr) };
}
function fail(msg) { process.stderr.write(`tick: ${msg}\n`); process.exit(1); }

const pick = run(PICK, ['orchestrator', '--json'], 120000);
if (pick.error || (pick.code !== 0 && pick.code !== 2)) fail(`pick.mjs: ${pick.error || `код ${pick.code}`}${pick.stderr ? ` — ${pick.stderr}` : ''}`);

let age = Infinity;
try { age = Date.now() - statSync(join(STATE, 'capacity.json')).mtimeMs; } catch { /* нет файла */ }
if (age > CAPACITY_MAX_AGE_MS) {
  const cal = run(CALIBRATE, [], 600000);
  if (cal.error || cal.code !== 0) fail(`калибровка calibrate.mjs: ${cal.error || `код ${cal.code}`}${cal.stderr ? ` — ${cal.stderr}` : ''}`);
}
process.exit(0);
