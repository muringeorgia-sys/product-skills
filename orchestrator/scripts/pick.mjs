import { readFileSync, writeFileSync, renameSync, openSync, readSync, fstatSync, closeSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { walk, scanClaudeFile, effPct, modelKey } from './calibrate.mjs';

const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'));
const forecast = config.forecast || {};
const MAX_AGE_MIN = forecast.snapshotMaxAgeMin ?? 15;
const STALE_MAX_AGE_MIN = forecast.staleMaxAgeMin ?? 1440;
const LOGIN_HINT_MIN = 180; // дольше — оценка идёт, но PO просим проверить вход Claude в bb
const FIVE_HOURS = 5 * 3600000;
const LOG_EVERY_MS = 10 * 60000;
const LOG_KEEP_MS = 30 * 86400000;
export const STATE_DIR = join(homedir(), '.claude', 'hooks', 'orchestrator', 'state');
export const CLAUDE_ROOT = join(homedir(), '.claude', 'projects');

export function readUsage() {
  // bb is a .cmd entrypoint on Windows. The command is fixed: no user input in shell.
  const args = ['plugin', 'rpc', 'call', 'usage-4', 'getUsage', '--json'];
  const raw = process.platform === 'win32'
    ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'bb ' + args.join(' ')], { encoding: 'utf8', timeout: 30000, windowsHide: true })
    : execFileSync('bb', args, { encoding: 'utf8', timeout: 30000 });
  return JSON.parse(raw.replace(/^﻿/, ''));
}

// ---------- надёжное чтение: снимок и журнал (spec 4) ----------

const validPercent = w => w && typeof w.usedPercent === 'number' && Number.isFinite(w.usedPercent) && w.usedPercent >= 0;
const hasValidWindows = p => Array.isArray(p?.windows) && p.windows.some(validPercent);
const ageMin = (iso, now) => (now - Date.parse(iso)) / 60000;
const shortError = e => String(e?.message || e).split(/\r?\n/).find(Boolean)?.slice(0, 160) || 'ошибка';

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; }
}
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
}
const cleanWindows = windows => (Array.isArray(windows) ? windows : []).map(w => {
  const out = {};
  for (const k of ['label', 'kind', 'usedPercent', 'resetsAt', 'overdrawn']) if (w?.[k] !== undefined) out[k] = w[k];
  return out;
});

function saveSnapshot(stateDir, live, prev, now) {
  try {
    const nowIso = new Date(now).toISOString();
    const providers = live.providers.map(p => {
      if (!hasValidWindows(p)) {
        // Пустой ответ не затирает данные: переносим прошлую запись с её dataAt — её возраст считается от него.
        const old = prev?.providers?.find(o => o.id === p.id && hasValidWindows(o));
        if (old) return { id: p.id, enabled: p.enabled === true, stale: old.stale === true, dataAt: old.dataAt ?? prev.savedAt, windows: cleanWindows(old.windows) };
      }
      return { id: p.id, enabled: p.enabled === true, stale: p.stale === true, dataAt: p.dataAt ?? live.at ?? nowIso, windows: cleanWindows(p.windows) };
    });
    writeAtomic(join(stateDir, 'usage-last.json'), JSON.stringify({ savedAt: nowIso, at: live.at ?? nowIso, providers }) + '\n');
  } catch { /* запись состояния не роняет выбор */ }
}

function lastLogAt(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const size = fstatSync(fd).size;
    const len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    const line = buf.toString('utf8').trim().split('\n').pop();
    return Date.parse(JSON.parse(line).at);
  } catch { return NaN; } finally { if (fd !== undefined) try { closeSync(fd); } catch {} }
}

function appendLog(stateDir, live, now) {
  try {
    const file = join(stateDir, 'usage-log.jsonl');
    const last = lastLogAt(file);
    if (Number.isFinite(last) && now - last < LOG_EVERY_MS) return;
    const providers = {};
    for (const p of live.providers) providers[p.id] = cleanWindows(p.windows).map(({ kind, label, usedPercent, resetsAt }) => ({ kind, label, usedPercent, resetsAt }));
    const keep = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => {
      if (!line.trim()) return false;
      try { return now - Date.parse(JSON.parse(line).at) <= LOG_KEEP_MS; } catch { return false; }
    }) : [];
    keep.push(JSON.stringify({ at: new Date(now).toISOString(), providers }));
    writeAtomic(file, keep.join('\n') + '\n');
  } catch { /* молча */ }
}

// Возвращает { usage, notes } или бросает ошибку «Usage 4 недоступен: …».
export function loadUsage({ usageFile, now = Date.now(), stateDir = STATE_DIR, read = readUsage } = {}) {
  if (usageFile) return { usage: JSON.parse(readFileSync(usageFile, 'utf8').replace(/^﻿/, '')), notes: [] };
  const snap = readJson(join(stateDir, 'usage-last.json'));
  const snapAge = snap && Array.isArray(snap.providers) ? ageMin(snap.savedAt, now) : NaN;
  const snapFresh = snapAge <= MAX_AGE_MIN;
  let live;
  try {
    live = read();
    if (!live || !Array.isArray(live.providers)) throw new Error('ответ без providers');
  } catch (error) {
    if (!snapFresh) {
      const why = Number.isFinite(snapAge) ? `снимок ${Math.round(snapAge)} мин старше ${MAX_AGE_MIN} мин` : 'снимка нет';
      const claude = snap?.providers?.find(p => p.id === 'claude-code');
      if (claude && snapAge <= STALE_MAX_AGE_MIN) {
        // Старый снимок годится только Claude Ultra — для оценки по логам; остальные пулы закрыты.
        const m = Math.round(snapAge);
        return {
          usage: { at: snap.at, providers: snap.providers.map(p => p.id === 'claude-code'
            ? { ...p, stale: true, dataAt: new Date(Math.min(Date.parse(p.dataAt) || Infinity, Date.parse(snap.savedAt))).toISOString(), snapshotMin: m }
            : { ...p, unavailable: why }) },
          notes: [`Usage 4 недоступен (${shortError(error)}): ${why}, Claude Ultra — по снимку и логам`],
        };
      }
      throw new Error(`Usage 4 недоступен: ${shortError(error)}; ${why}`);
    }
    const m = Math.max(0, Math.round(snapAge));
    return {
      usage: { at: snap.at, providers: snap.providers.map(p => ({ ...p, snapshotMin: m })) },
      notes: [`Usage 4 недоступен (${shortError(error)}): снимок ${m} мин`],
    };
  }
  const notes = [];
  const providers = live.providers.map(p => {
    if (hasValidWindows(p) || !snapFresh) return p;
    const old = snap.providers.find(o => o.id === p.id && hasValidWindows(o));
    const m = old ? ageMin(old.dataAt ?? snap.savedAt, now) : NaN;
    if (!(m <= MAX_AGE_MIN)) return p;
    const min = Math.max(0, Math.round(m));
    notes.push(`${p.id}: нет окон в ответе Usage 4, снимок ${min} мин`);
    return { ...p, stale: old.stale, dataAt: old.dataAt, windows: old.windows, snapshotMin: min };
  });
  saveSnapshot(stateDir, live, snap, now);
  appendLog(stateDir, live, now);
  return { usage: { ...live, providers }, notes };
}

// ---------- оценка Claude Ultra по логам, когда Usage 4 не обновляется ----------

export function claudeSpendSince(sinceMs, claudeRoot = CLAUDE_ROOT) {
  const rows = [], seen = new Set();
  for (const f of walk(claudeRoot)) if (f.mtimeMs >= sinceMs) scanClaudeFile(f.path, sinceMs, seen, rows);
  return rows;
}
const comma1 = x => String(Math.round(x * 10) / 10).replace('.', ',');
const windowKey = w => w.kind === 'five-hour' ? 'fiveHour' : w.kind === 'weekly' ? (/fable/i.test(w.label || '') ? 'fableWeekly' : 'weekly') : null;

// Окно 5 ч цепочкой: прошедший сброс → новое окно с первой записи логов после границы, длиной 5 ч; закончилось —
// следующее с первой записи после его конца, и так до now. Возвращает { start, end } текущего окна или null (записей после границы нет).
export function chainFiveHour(times, boundary, now) {
  let from = boundary;
  for (;;) {
    const first = times.find(t => t >= from && t <= now);
    if (first === undefined) return null;
    if (first + FIVE_HOURS > now) return { start: first, end: first + FIVE_HOURS };
    from = first + FIVE_HOURS;
  }
}

// Данные claude-code старше snapshotMaxAgeMin, но не старше staleMaxAgeMin (24 ч): проценты + расход eq из логов / ёмкость.
// Старше LOGIN_HINT_MIN (3 ч) — пул открыт, но в reason «проверь вход Claude в bb»; старше staleMaxAgeMin — оценки нет, assess закрывает пул.
export function estimateFromLogs(usage, { now = Date.now(), capacity = null, claudeRoot = CLAUDE_ROOT } = {}) {
  const p = usage?.providers?.find(x => x.id === 'claude-code');
  if (!p || p.enabled !== true || !(p.stale === true || Number.isFinite(p.snapshotMin))) return usage;
  const dataAt = Date.parse(p.dataAt);
  const age = (now - dataAt) / 60000;
  if (!Number.isFinite(age) || age <= MAX_AGE_MIN || age > STALE_MAX_AGE_MIN) return usage;
  const windows = Array.isArray(p.windows) ? p.windows : [];
  const passedResets = windows.map(w => Date.parse(w.resetsAt)).filter(t => Number.isFinite(t) && t <= now);
  let rows;
  try { rows = claudeSpendSince(Math.min(dataAt, ...passedResets), claudeRoot).filter(r => r.t <= now).sort((x, y) => x.t - y.t); } catch { return usage; }
  const times = rows.map(r => r.t);
  const spend = (from, fableOnly) => rows.reduce((a, r) => a + (r.t >= from && (!fableOnly || r.fable) ? r.v : 0), 0);
  const hm = t => formatReset(new Date(t).toISOString())?.split(' в ')[1];
  let text = null;
  const out = windows.map(w => {
    const key = windowKey(w);
    if (!key || !validPercent(w)) return w;
    const cap = capacityValue(capacity, 'claude-code', key);
    if (!cap) return w; // ёмкость неизвестна — процент как есть
    const reset = Date.parse(w.resetsAt);
    const passed = Number.isFinite(reset) && reset <= now;
    if (key === 'fiveHour' && passed) {
      const win = chainFiveHour(times, reset, now);
      const add = win ? spend(win.start) / cap * 100 : 0;
      text = win
        ? `оценка по логам: сброс 5 ч прошёл, окно с ${hm(win.start)}: 0% + ${comma1(add)} п.п. за ${Math.round((now - win.start) / 60000)} мин`
        : `оценка по логам: сброс 5 ч прошёл, после него расхода в логах нет: 0%`;
      return { ...w, usedPercent: Math.round(add * 100) / 100, resetsAt: win ? new Date(win.end).toISOString() : null, estimated: true };
    }
    const add = spend(passed ? reset : dataAt, key === 'fableWeekly') / cap * 100;
    const base = passed ? 0 : effPct(w.usedPercent);
    if (key === 'fiveHour') text = `оценка по логам: ${comma1(base)}% + ${comma1(add)} п.п. за ${Math.round(age)} мин`;
    const nextReset = !passed ? w.resetsAt : new Date(reset + 168 * 3600000).toISOString();
    return { ...w, usedPercent: Math.round((base + add) * 100) / 100, resetsAt: nextReset, estimated: true };
  });
  const login = age > LOGIN_HINT_MIN;
  const estimate = { ageMin: Math.round(age), login, text: (text || `оценка по логам за ${Math.round(age)} мин`) + (login ? `; данным ${Math.round(age)} мин — проверь вход Claude в bb` : '') };
  return { ...usage, providers: usage.providers.map(x => x === p ? { ...p, stale: false, windows: out, estimate } : x) };
}

// ---------- ручная блокировка пула (лимит аккаунта, которого нет в Usage 4) ----------
// state/blocked.json: { "<провайдер>": { until, reason, at } }. Не читается или битый — блокировок нет.
export function loadBlocks(stateDir = STATE_DIR) {
  const b = readJson(join(stateDir, 'blocked.json'));
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
function activeBlock(blocks, provider, now) {
  const b = blocks?.[provider];
  const until = Date.parse(b?.until);
  return Number.isFinite(until) && until > now ? { until: new Date(until).toISOString(), reason: typeof b.reason === 'string' ? b.reason : '' } : null;
}
export function setBlock(stateDir, provider, { minutes = 60, reason = '', now = Date.now() } = {}) {
  const blocks = loadBlocks(stateDir);
  blocks[provider] = { until: new Date(now + minutes * 60000).toISOString(), reason, at: new Date(now).toISOString() };
  mkdirSync(stateDir, { recursive: true });
  writeAtomic(join(stateDir, 'blocked.json'), JSON.stringify(blocks, null, 2) + '\n');
  return blocks[provider];
}
export function clearBlock(stateDir, provider) {
  const blocks = loadBlocks(stateDir);
  const had = provider in blocks;
  delete blocks[provider];
  mkdirSync(stateDir, { recursive: true });
  writeAtomic(join(stateDir, 'blocked.json'), JSON.stringify(blocks, null, 2) + '\n');
  return had;
}

// ---------- пороги ----------

function weeklyPace(resetsAt, now) {
  const reset = Date.parse(resetsAt);
  const hoursLeft = (reset - now) / 3600000;
  return Number.isFinite(reset) && hoursLeft > 0 && hoursLeft <= 168 ? (168 - hoursLeft) / 168 * 100 : NaN;
}

function assess(step, usage, now) {
  const p = usage?.providers?.find(p => p.id === step.provider);
  const rules = config.pools[step.provider];
  const limits = rules?.profiles ? rules.profiles[step.profile || 'worker'] : rules;
  const failures = [], resets = [], blockedResets = [], passed = [], checks = {};
  const block = activeBlock(usage?.blocked, step.provider, now);
  if (block) {
    resets.push(block.until); blockedResets.push(block.until);
    return { failures: [`заблокирован до ${formatReset(block.until)}${block.reason ? `: ${block.reason}` : ''}`], resets, blockedResets, passed, checks };
  }
  if (!p || p.enabled !== true) return { failures: ['провайдер отсутствует или выключен'], resets, blockedResets, passed, checks };
  if (!limits) return { failures: ['порог/профиль не настроен'], resets, blockedResets, passed, checks };
  if (p.unavailable) return { failures: [p.unavailable], resets, blockedResets, passed, checks };
  if (Number.isFinite(p.snapshotMin)) passed.push(`снимок ${p.snapshotMin} мин`);
  if (p.estimate) passed.push(p.estimate.text);
  if (p.stale === true) {
    const age = ageMin(p.dataAt, now);
    if (!(age <= MAX_AGE_MIN)) {
      const hint = p.id === 'claude-code' && !(age <= STALE_MAX_AGE_MIN) ? ': проверь вход Claude в bb' : '';
      return { failures: [`данные Usage 4 устарели${Number.isFinite(age) ? ` (${Math.round(age)} мин)` : ''}${hint}`], resets, blockedResets, passed, checks };
    }
    passed.push(`данные ${Math.max(0, Math.round(age))} мин`);
  }
  const windows = Array.isArray(p.windows) ? p.windows : [];
  function check(key, name, match, threshold, inclusive = false, notOverdrawn = false) {
    const w = windows.find(match);
    const reset = Date.parse(w?.resetsAt);
    const resetIso = Number.isFinite(reset) && reset > now ? new Date(reset).toISOString() : null;
    if (resetIso) resets.push(resetIso);
    function fail(message) {
      failures.push(message);
      if (resetIso) blockedResets.push(resetIso);
    }
    if (!validPercent(w)) { fail(`${name}: нет окна с корректным процентом`); return; }
    if (notOverdrawn && typeof w.overdrawn !== 'boolean') { fail(`${name}: нет признака overdrawn`); return; }
    if (notOverdrawn && w.overdrawn) { fail(`${name}: overdrawn`); return; }
    if (!Number.isFinite(threshold)) { fail(`${name}: нет корректного resetsAt для темпа недели`); return; }
    if (key) checks[key] = { used: w.usedPercent, threshold, inclusive, resetsAt: resetIso };
    if (inclusive ? w.usedPercent > threshold : w.usedPercent >= threshold) {
      fail(`${name}: ${w.usedPercent}% ${inclusive ? '>' : '≥'} ${threshold.toFixed(2)}%`);
    } else passed.push(`${name}: ${w.usedPercent}% ${inclusive ? '≤' : '<'} ${threshold.toFixed(2)}%`);
  }
  const weeklyMatch = w => w.kind === 'weekly' && !/fable/i.test(w.label || '');
  const fableMatch = w => w.kind === 'weekly' && /fable/i.test(w.label || '');
  if ('fiveHourLt' in limits) check('fiveHour', '5 ч', w => w.kind === 'five-hour', limits.fiveHourLt);
  if ('weeklyLt' in limits) check('weekly', 'неделя', weeklyMatch, limits.weeklyLt);
  if ('weeklyPaceOffset' in limits) {
    const pace = weeklyPace(windows.find(weeklyMatch)?.resetsAt, now);
    check('weekly', 'неделя / темп', weeklyMatch, Math.min(pace + limits.weeklyPaceOffset, limits.weeklyMax), true);
  }
  if ('fableWeeklyPaceOffset' in limits) {
    const pace = weeklyPace(windows.find(fableMatch)?.resetsAt, now);
    check('fableWeekly', 'Fable неделя / темп', fableMatch, Math.min(pace + limits.fableWeeklyPaceOffset, limits.fableWeeklyMax), true);
  }
  if ('monthLt' in limits) check(null, 'месяц', w => w.label === 'Месяц', limits.monthLt);
  if ('dayLt' in limits) check(null, 'сегодня', w => w.label?.startsWith('Сегодня /'), limits.dayLt, false, limits.requireNotOverdrawn === true);
  return { failures, resets, blockedResets, passed, checks, limits };
}

export function pick(role, usage, { skip = [], now = Date.now() } = {}) {
  const chain = config.chains[role];
  if (!Array.isArray(chain)) throw new Error(`Неизвестная роль: ${role}`);
  const reasons = [], resets = [];
  for (const step of chain) {
    const pool = step.provider;
    if (skip.includes(pool)) { reasons.push(`${pool}: пропущен через --skip`); continue; }
    const state = assess(step, usage, now);
    resets.push(...state.blockedResets);
    if (!state.failures.length) {
      const result = { role, provider: step.provider, model: step.model, reasoning: step.reasoning,
        pool, reason: [...reasons, `${pool}: ${state.passed.join('; ')}`].join(' | ') };
      for (const key of ['profile', 'maxUsdPerTicket', 'note']) if (step[key] !== undefined) result[key] = step[key];
      if (state.resets.length) result.resetsAt = state.resets.sort()[0];
      return result;
    }
    reasons.push(`${pool}: ${state.failures.join('; ')}`);
  }
  return { role, waiting: true, nextReset: resets.sort()[0] ?? null, reasons };
}

// ---------- прогноз волны (spec 3) ----------

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
// Asia/Bishkek = UTC+6 без перехода на летнее время.
export function formatReset(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + 6 * 3600000);
  const two = n => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)} (${WEEKDAYS[d.getUTCDay()]}) в ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
const POOL_NAMES = { 'claude-code': 'Claude Ultra', 'acp-codex-personal': 'Codex Personal', codex: 'Codex Enterprise', 'acp-claude-api': 'API' };
const round1 = x => Math.round(x * 10) / 10;
const positive = x => typeof x === 'number' && Number.isFinite(x) && x > 0;

function capacityValue(capacity, provider, key) {
  const c = capacity?.pools?.[provider]?.[key];
  const d = forecast.capacity?.[provider]?.[key];
  if (c && positive(c.value) && positive(c.points)) return c.points < 3 && positive(d) ? Math.min(c.value, d) : c.value;
  return positive(d) ? d : null;
}
// Норма тикета: norms[роль][провайдер] → normsByModel[провайдер][модель шага] → forecast.defaultNorm[провайдер].
export function normValue(capacity, role, provider, model) {
  const r = capacity?.norms?.[role]?.[provider]?.median;
  if (positive(r)) return { value: r, source: 'role' };
  const key = modelKey(provider, model);
  const m = key ? capacity?.normsByModel?.[provider]?.[key]?.median : null;
  if (positive(m)) return { value: m, source: 'model' };
  const d = forecast.defaultNorm?.[provider];
  return positive(d) ? { value: d, source: 'default' } : { value: null, source: null };
}

export function plan(requests, usage, { skip = [], now = Date.now(), capacity = null, notes = [] } = {}) {
  const max = config.maxParallelWorkers ?? 8;
  const tickets = [], waiting = [], deferred = [], warnings = [...notes];
  const added = {}; // provider → { fiveHour, weekly, fableWeekly }
  if (capacity) {
    const age = (now - Date.parse(capacity.updatedAt)) / 3600000;
    if (!(age <= (forecast.capacityMaxAgeHours ?? 48))) warnings.push(`capacity.json старше ${forecast.capacityMaxAgeHours ?? 48} ч${Number.isFinite(age) ? ` (${Math.round(age)} ч)` : ''}`);
    if (Date.parse(capacity.updatedAt) < Date.parse(forecast.planChangedAt)) warnings.push('capacity.json рассчитан до смены тарифа (planChangedAt)');
  }
  const est = usage?.providers?.find(x => x.id === 'claude-code')?.estimate;
  if (est) warnings.push(`Claude Ultra: Usage 4 не обновляется ${est.ageMin} мин, занятость оценена по логам; расход вне этого ПК не учтён`);
  if (est?.login) warnings.push(`Claude Ultra: данным Usage 4 ${est.ageMin} мин — проверь вход Claude в bb`);
  let n = 0;
  for (const { role, count } of requests) {
    for (let i = 0; i < count; i++) {
      n++;
      if (tickets.length >= max) { deferred.push({ n, role }); continue; }
      const reasons = [], blocked = [];
      let placed = null;
      for (const step of config.chains[role]) {
        const pool = step.provider;
        if (skip.includes(pool)) { reasons.push(`${pool}: пропущен через --skip`); continue; }
        const state = assess(step, usage, now);
        if (state.failures.length) { reasons.push(`${pool}: ${state.failures.join('; ')}`); blocked.push(...state.blockedResets); continue; }
        let addPercent = null, normSource = null;
        if (state.limits && 'fiveHourLt' in state.limits) {
          const nv = normValue(capacity, role, pool, step.model);
          const norm = nv.value;
          normSource = nv.source;
          const acc = added[pool] || { fiveHour: 0, weekly: 0, fableWeekly: 0 };
          const share = {};
          const over = [];
          for (const key of ['fiveHour', 'weekly', 'fableWeekly']) {
            const c = state.checks[key];
            const cap = capacityValue(capacity, pool, key);
            if (!c || !cap || !norm) continue;
            share[key] = norm / cap * 100;
            const after = c.used + acc[key] + share[key];
            if (c.inclusive ? after > c.threshold : after >= c.threshold) {
              over.push(`прогноз ${key === 'fiveHour' ? '5 ч' : key === 'weekly' ? 'неделя' : 'Fable неделя'} ${round1(after)}% ${c.inclusive ? '>' : '≥'} ${c.threshold.toFixed(2)}%`);
              if (c.resetsAt) blocked.push(c.resetsAt);
            }
          }
          if (over.length) { reasons.push(`${pool}: ${over.join('; ')}`); continue; }
          for (const key of Object.keys(share)) acc[key] += share[key];
          added[pool] = acc;
          addPercent = share.fiveHour !== undefined ? round1(share.fiveHour) : null;
        }
        placed = { n, role, provider: pool, model: step.model, reasoning: step.reasoning,
          profile: config.pools[pool]?.profiles ? (step.profile || 'worker') : null, addPercent, normSource };
        break;
      }
      if (placed) tickets.push(placed);
      else waiting.push({ n, role, reasons, nextReset: formatReset(blocked.sort()[0]) });
    }
  }
  // Сводка по пулам с окном 5 ч.
  const pools = {};
  for (const [provider, rules] of Object.entries(config.pools)) {
    if (!rules.profiles || !Object.values(rules.profiles).some(l => 'fiveHourLt' in l)) continue;
    const p = usage?.providers?.find(x => x.id === provider);
    const windows = Array.isArray(p?.windows) ? p.windows : [];
    const five = windows.find(w => w.kind === 'five-hour' && validPercent(w));
    const week = windows.find(w => w.kind === 'weekly' && !/fable/i.test(w.label || '') && validPercent(w));
    const acc = added[provider] || { fiveHour: 0, weekly: 0 };
    const weeklyCap = capacityValue(capacity, provider, 'weekly');
    pools[provider] = {
      fiveHourNow: five ? round1(five.usedPercent) : null,
      fiveHourAfter: five ? round1(five.usedPercent + acc.fiveHour) : null,
      weeklyNow: week ? round1(week.usedPercent) : null,
      weeklyAfter: week && weeklyCap ? round1(week.usedPercent + acc.weekly) : null,
      resetsAt: formatReset(five?.resetsAt),
    };
  }
  const parts = [];
  for (const [provider, s] of Object.entries(pools)) {
    const name = POOL_NAMES[provider] || provider;
    const count = tickets.filter(t => t.provider === provider).length;
    if (s.fiveHourNow === null) { parts.push(`${name} нет данных${count ? `, тикетов ${count}` : ''}`); continue; }
    const mark = usage?.providers?.find(x => x.id === provider)?.estimate ? ' (оценка)' : '';
    if (!count) { parts.push(mark ? `${name} 5 ч ${Math.round(s.fiveHourNow)}%${mark}, без изменений` : `${name} без изменений`); continue; }
    const week = s.weeklyNow === null ? 'неделя нет данных'
      : s.weeklyAfter === null ? `неделя ${Math.round(s.weeklyNow)}% (ёмкость недели неизвестна)`
      : `неделя ${Math.round(s.weeklyNow)}% → ${Math.round(s.weeklyAfter)}%`;
    parts.push(`${name} 5 ч ${Math.round(s.fiveHourNow)}% → ${Math.round(s.fiveHourAfter)}%${mark}, ${week}`);
  }
  const enterprise = tickets.filter(t => t.provider === 'codex').length;
  if (enterprise) parts.push(`Codex Enterprise тикетов ${enterprise}`);
  const api = tickets.filter(t => t.provider === 'acp-claude-api');
  if (!api.length) parts.push('API 0 $');
  else {
    const caps = api.map(t => config.chains[t.role].find(s => s.provider === 'acp-claude-api' && s.model === t.model)?.maxUsdPerTicket);
    parts.push(caps.every(positive) ? `API до ${caps.reduce((a, b) => a + b, 0)} $ (тикетов ${api.length})` : `API тикетов ${api.length}, расход не оценён`);
  }
  if (waiting.length) parts.push(`ждут ${waiting.length}`);
  if (deferred.length) parts.push(`отложено ${deferred.length} (больше ${max} параллельно)`);
  return { tickets, waiting, deferred, pools, warnings, line: `Прогноз волны: ${parts.join('; ')}` };
}

// ---------- CLI ----------

function parseFlags(args) {
  const opts = { json: false, skip: [], usageFile: undefined, claudeRoot: undefined, stateDir: undefined, minutes: undefined, reason: undefined, now: Date.now(), rest: [] };
  while (args.length) {
    const flag = args.shift();
    if (flag === '--json') opts.json = true;
    else if (['--skip', '--usage-file', '--now', '--claude-root', '--state-dir', '--minutes', '--reason'].includes(flag)) {
      const value = args.shift();
      if (!value || value.startsWith('--')) throw new Error(`Нет значения ${flag}`);
      if (flag === '--skip') opts.skip = value.split(',').filter(Boolean);
      else if (flag === '--state-dir') opts.stateDir = value;
      else if (flag === '--reason') opts.reason = value.slice(0, 200);
      else if (flag === '--minutes') {
        opts.minutes = Number(value);
        if (!(opts.minutes > 0 && opts.minutes <= 7 * 24 * 60)) throw new Error('Некорректное --minutes: нужно число минут от 1 до 10080');
      }
      else if (flag === '--claude-root') opts.claudeRoot = value;
      else if (flag === '--now') {
        opts.now = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
        if (!Number.isFinite(opts.now)) throw new Error('Некорректное --now: нужен ISO timestamp с часовым поясом');
      } else opts.usageFile = value;
    } else if (flag.startsWith('--')) throw new Error(`Неизвестный аргумент: ${flag}`);
    else opts.rest.push(flag);
  }
  return opts;
}

// Папка состояния: --state-dir или state/. С --usage-file блокировки читаются только при явном --state-dir.
const stateDirOf = opts => opts.stateDir || STATE_DIR;
function withBlocks(usage, opts) {
  if (opts.usageFile && !opts.stateDir) return usage;
  return { ...usage, blocked: loadBlocks(stateDirOf(opts)) };
}

// С --usage-file логи этой машины не читаются, пока корень логов не передан явно (--claude-root).
function withEstimate(usage, opts, capacity) {
  if (opts.usageFile && !opts.claudeRoot) return usage;
  return estimateFromLogs(usage, { now: opts.now, capacity, claudeRoot: opts.claudeRoot || CLAUDE_ROOT });
}

function mainPlan(args) {
  const opts = parseFlags(args);
  const requests = opts.rest.map(a => {
    const m = /^([A-Za-z]+)(?::(\d+))?$/.exec(a);
    if (!m || !config.chains[m[1]]) throw new Error(`Неизвестная роль в плане: ${a}`);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (!(count >= 1)) throw new Error(`Число тикетов должно быть ≥ 1: ${a}`);
    return { role: m[1], count };
  });
  if (!requests.length) throw new Error('Укажите тикеты: node pick.mjs plan <роль>:<число> [...] [--json] [--usage-file json] [--claude-root dir] [--now ISO]');
  let loaded;
  try { loaded = loadUsage({ usageFile: opts.usageFile, now: opts.now, stateDir: stateDirOf(opts) }); }
  catch (error) {
    let n = 0;
    const waiting = requests.flatMap(r => Array.from({ length: r.count }, () => ({ n: ++n, role: r.role, reasons: [error.message], nextReset: null })));
    const result = { tickets: [], waiting, deferred: [], pools: {}, warnings: [error.message], line: 'Прогноз волны: нет данных Usage 4' };
    console.log(opts.json ? JSON.stringify(result) : result.line);
    process.exitCode = 2; return;
  }
  const capacity = opts.usageFile ? null : readJson(join(stateDirOf(opts), 'capacity.json'));
  loaded.usage = withBlocks(withEstimate(loaded.usage, opts, capacity), opts);
  const result = plan(requests, loaded.usage, { skip: opts.skip, now: opts.now, capacity, notes: loaded.notes });
  if (opts.json) console.log(JSON.stringify(result));
  else {
    console.log(result.line);
    for (const t of result.tickets) console.log(`#${t.n} ${t.role}: ${t.provider} ${t.model} ${t.reasoning}${t.profile ? ` (${t.profile})` : ''}${t.addPercent !== null ? ` +${t.addPercent}% 5 ч` : ''}`);
    for (const t of result.waiting) console.log(`#${t.n} ${t.role}: ждать${t.nextReset ? ` до ${t.nextReset}` : ''} — ${t.reasons.join(' | ')}`);
    for (const t of result.deferred) console.log(`#${t.n} ${t.role}: отложен`);
    for (const w of result.warnings) console.log(`! ${w}`);
  }
  process.exitCode = result.tickets.length ? 0 : 2;
}

// node pick.mjs block <провайдер> [--minutes N] [--reason "текст"] | unblock <провайдер>  [--state-dir d] [--now ISO]
function mainBlock(cmd, args) {
  const opts = parseFlags(args);
  const provider = opts.rest[0];
  if (!provider || opts.rest.length > 1 || !config.pools[provider]) throw new Error(`Укажите провайдера из config.json → pools: node pick.mjs ${cmd} <${Object.keys(config.pools).join('|')}>${cmd === 'block' ? ' [--minutes 60] [--reason "текст"]' : ''}`);
  const dir = stateDirOf(opts);
  if (cmd === 'unblock') {
    const had = clearBlock(dir, provider);
    console.log(JSON.stringify({ provider, unblocked: true, wasBlocked: had }));
    return;
  }
  const b = setBlock(dir, provider, { minutes: opts.minutes ?? 60, reason: opts.reason || '', now: opts.now });
  console.log(JSON.stringify({ provider, ...b, untilText: formatReset(b.until) }));
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'plan') return mainPlan(args.slice(1));
  if (args[0] === 'block' || args[0] === 'unblock') return mainBlock(args[0], args.slice(1));
  const role = args.shift();
  const opts = parseFlags(args);
  if (opts.rest.length) throw new Error(`Неизвестный аргумент: ${opts.rest[0]}`);
  if (!role || !config.chains[role]) throw new Error('Укажите известную роль: node pick.mjs <роль> [--json] [--skip provider,...] [--usage-file json] [--claude-root dir] [--state-dir dir] [--now ISO] | plan <роль>:<число> ... | block <провайдер> [--minutes N] [--reason текст] | unblock <провайдер>');
  let loaded;
  try { loaded = loadUsage({ usageFile: opts.usageFile, now: opts.now, stateDir: stateDirOf(opts) }); }
  catch (error) {
    const result = { role, waiting: true, nextReset: null, reasons: [error.message.startsWith('Usage 4 недоступен') ? error.message : `Usage 4 недоступен: ${error.message}`] };
    console.log(JSON.stringify(result)); process.exitCode = 2; return;
  }
  const capacity = opts.usageFile ? null : readJson(join(stateDirOf(opts), 'capacity.json'));
  const result = pick(role, withBlocks(withEstimate(loaded.usage, opts, capacity), opts), { skip: opts.skip, now: opts.now });
  console.log(opts.json || result.waiting ? JSON.stringify(result) : `${result.provider} ${result.model} ${result.reasoning} — ${result.reason}`);
  if (result.waiting) process.exitCode = 2;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
