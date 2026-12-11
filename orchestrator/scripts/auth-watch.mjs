// Сторож входа Claude Code (подписка Ultra) — 08.12.2026.
// Зачем: 08.12 в 13:06 сервер отозвал OAuth-токен Claude («OAuth access token has been revoked»).
// Треды claude-code ещё ~1 ч работали, потом все упали («API usage limits»); Usage 4 молча держал старые
// проценты, оркестратор продолжал слать тикеты в Claude, PO узнал через 1,5 ч.
// Что делает (раз в 5 минут, автоматизация bb «Сторож входа Claude»):
//   1. Признаки сбоя: Usage 4 пишет `unauthenticated`; `claude auth status` — не подписка claude.ai;
//      в журналах сессий ~/.claude/projects за 15 мин — 401 / revoked / «/login» / «API usage limits».
//   2. Сбой → блок пула claude-code в pick.mjs на 30 мин (продлевается каждым запуском, сам истекает,
//      если сторож умер) + уведомление PO на телефон и десктоп с одной командой починки.
//   3. Вход вернулся → снять блок, уведомить, перечислить треды Claude, упавшие за время сбоя.
// Ничего не печатает, когда всё в порядке (тихий тик автоматизации).
// Ручной запуск: node auth-watch.mjs [--dry] [--verbose] [--window-min N]
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, readdirSync, openSync, readSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setBlock, clearBlock, loadBlocks, STATE_DIR } from './pick.mjs';

const DRY = process.argv.includes('--dry');
const VERBOSE = process.argv.includes('--verbose');
const NOW = Date.now();
const STATE_FILE = join(STATE_DIR, 'auth-watch.json');
const BLOCK_MARK = 'auth-watch';
const BLOCK_MIN = 30;
const WIN_ARG = process.argv.indexOf('--window-min');
const ERROR_WINDOW_MIN = WIN_ARG > 0 ? Number(process.argv[WIN_ARG + 1]) : 15; // --window-min — только для проверки на старом сбое
const RENOTIFY_MIN = 60;
const FIX = 'claude auth login --claudeai';
const CLAUDE_EXE = [join(homedir(), '.local', 'bin', 'claude.exe'), 'claude'].find(p => p === 'claude' || existsSync(p));
const AUTH_ERR = /OAuth (access )?token (has been revoked|has expired)|authentication_error|Please run \/login|specified API usage limits|Invalid API key|Credit balance is too low/i;

function bb(args, timeout = 30000) {
  // bb — .cmd на Windows; аргументы фиксированные, без пользовательского ввода, без % & | ^ ! < >.
  return process.platform === 'win32'
    ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'bb ' + args.map(a => /[\s"]/.test(a) ? `"${a.replace(/"/g, "'")}"` : a).join(' ')], { encoding: 'utf8', timeout, windowsHide: true })
    : execFileSync('bb', args, { encoding: 'utf8', timeout });
}
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };

// 1. Usage 4: последняя строка «Claude usage attempts».
function usage4Signal() {
  try {
    const lines = bb(['plugin', 'logs', 'usage-4', '-n', '60']).split(/\r?\n/).filter(l => l.includes('Claude usage attempts'));
    const last = lines.at(-1);
    if (!last) return { known: false };
    const ts = Number((last.match(/"ts":(\d+)/) || [])[1]);
    const age = Number.isFinite(ts) ? (NOW - ts) / 60000 : null;
    if (age != null && age > 20) return { known: false, note: `Usage 4 молчит ${Math.round(age)} мин` };
    const bad = /unauthenticated/.test(last) && !/stale=false/.test(last);
    return { known: true, bad, note: bad ? 'Usage 4: unauthenticated' : 'Usage 4: ok' };
  } catch (e) { return { known: false, note: 'Usage 4 не прочитан' }; }
}

// 2. claude auth status: вход именно подпиской claude.ai.
function authStatusSignal() {
  try {
    const raw = execFileSync(CLAUDE_EXE, ['auth', 'status', '--json'], { encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '' } });
    const v = JSON.parse(raw);
    const bad = v.loggedIn !== true || v.authMethod !== 'claude.ai' || !v.subscriptionType;
    return { known: true, bad, note: bad ? `вход: ${v.loggedIn ? v.authMethod || '?' : 'нет'}, подписка: ${v.subscriptionType || 'нет'}` : `вход: claude.ai ${v.subscriptionType}` };
  } catch { return { known: false, note: 'claude auth status не ответил' }; }
}

// 3. Свежие ошибки входа в журналах сессий Claude Code.
function tailText(f, bytes = 200000) {
  const size = statSync(f).size, fd = openSync(f, 'r');
  try { const n = Math.min(size, bytes), b = Buffer.alloc(n); readSync(fd, b, 0, n, size - n); return b.toString('utf8'); } finally { closeSync(fd); }
}
function transcriptSignal(sinceMs) {
  const root = join(homedir(), '.claude', 'projects');
  const hits = [];
  const walk = d => {
    let list = []; try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.jsonl')) {
        let m; try { m = statSync(p).mtimeMs; } catch { continue; }
        if (m < sinceMs) continue;
        for (const line of tailText(p).split('\n')) {
          if (!line.includes('rror') || !AUTH_ERR.test(line)) continue;
          let o; try { o = JSON.parse(line); } catch { continue; }
          if (!(o.isApiErrorMessage || o.error)) continue;
          const t = Date.parse(o.timestamp);
          if (!(t >= sinceMs)) continue;
          hits.push({ t, text: (JSON.stringify(o.message?.content ?? o.error).match(AUTH_ERR) || [''])[0] });
        }
      }
    }
  };
  walk(root);
  hits.sort((a, b) => b.t - a.t);
  return { known: true, bad: hits.length > 0, count: hits.length, last: hits[0], note: hits.length ? `${hits.length} ошибок входа в сессиях: ${hits[0].text}` : 'ошибок входа в сессиях нет' };
}

function notify(title, body) {
  if (DRY) { console.log(`[dry] уведомление: ${title} — ${body}`); return; }
  try { bb(['push-notifications', 'send', '--title', title, '--body', body]); } catch { console.log('уведомление не отправлено'); }
}

function failedClaudeThreads(sinceMs) {
  try {
    const list = JSON.parse(bb(['thread', 'list', '--json', '--limit', '300'], 60000).replace(/^﻿/, ''));
    return list.filter(t => t.providerId === 'claude-code' && t.status === 'error' && t.updatedAt >= sinceMs)
      .map(t => ({ id: t.id, title: t.title || t.titleFallback || '' }));
  } catch { return []; }
}

const state = readJson(STATE_FILE, { broken: false });
const prevBroken = state.broken === true;
const u4 = usage4Signal();
const auth = authStatusSignal();
// После восстановления старые ошибки не считаем: окно — с момента восстановления, но не больше 15 мин.
const errSince = Math.max(NOW - ERROR_WINDOW_MIN * 60000, state.recoveredAt || 0);
const tr = transcriptSignal(errSince);

const reasons = [u4, auth, tr].filter(s => s.known && s.bad).map(s => s.note);
// Сбой: любой признак. Восстановление (если был сбой): Usage 4 ok или вход подпиской, и нет свежих ошибок.
const broken = reasons.length > 0;
if (VERBOSE) console.log(JSON.stringify({ usage4: u4, auth, transcripts: { ...tr, last: tr.last?.text } }, null, 1));

if (broken) {
  if (!DRY) setBlock(STATE_DIR, 'claude-code', { minutes: BLOCK_MIN, reason: `${BLOCK_MARK}: вход Claude слетел — ${FIX}` });
  const next = { ...state, broken: true, since: prevBroken ? state.since : NOW, reasons, checkedAt: NOW };
  const due = !prevBroken || !(NOW - (state.notifiedAt || 0) < RENOTIFY_MIN * 60000);
  if (due) {
    notify('Claude: слетел вход, треды Claude падают', `Выполни в терминале: ${FIX} (аккаунт Ultra). Пока оркестратор не шлёт задачи в Claude.`);
    next.notifiedAt = NOW;
    console.log(`СБОЙ входа Claude: ${reasons.join('; ')}. Пул claude-code закрыт на ${BLOCK_MIN} мин (продлевается). Починка: ${FIX}`);
  }
  if (!DRY) { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + '\n'); }
} else if (prevBroken) {
  const ownBlock = (loadBlocks(STATE_DIR)['claude-code']?.reason || '').startsWith(BLOCK_MARK);
  if (!DRY && ownBlock) clearBlock(STATE_DIR, 'claude-code');
  const failed = failedClaudeThreads((state.since || NOW) - 60 * 60000);
  const mins = Math.round((NOW - (state.since || NOW)) / 60000);
  notify('Claude: вход восстановлен', failed.length ? `Сбой длился ~${mins} мин. Упали треды Claude: ${failed.length}. Список — в выводе автоматизации «Сторож входа Claude».` : `Сбой длился ~${mins} мин. Упавших тредов Claude нет.`);
  console.log(`Вход Claude восстановлен (сбой ~${mins} мин).` + (failed.length ? ` Упали и ждут повтора:\n` + failed.map(t => `- ${t.id} ${t.title}`).join('\n') : ''));
  if (!DRY) writeFileSync(STATE_FILE, JSON.stringify({ broken: false, recoveredAt: NOW, lastIncident: { since: state.since, until: NOW, reasons: state.reasons, failed } }, null, 2) + '\n');
}
