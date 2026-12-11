#!/usr/bin/env node
// Калибровка: ёмкость окон подписок (5 ч, неделя, Fable) и нормы на тикет → state/capacity.json.
// Только читает логи. Контракт: tmp/orchestrator/2026-12-08_ultra-оркестрация/spec.md, раздел 5.
// Расход в интервалах config.json → forecast.excludeIntervals в ёмкость не идёт.
// Запуск: node calibrate.mjs [--dry] [--snapshots <файл или папка>]... [--now ISO] [--plan-changed-at ISO]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOME = os.homedir();
const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULTS = {
  configFile: path.join(SKILL_DIR, 'config.json'),
  stateDir: path.join(HOME, '.claude', 'hooks', 'orchestrator', 'state'),
  claudeRoot: path.join(HOME, '.claude', 'projects'),
  codexRoots: { 'acp-codex-personal': path.join(HOME, '.codex-personal'), codex: path.join(HOME, '.codex') },
  spawnLog: path.join(HOME, '.claude', 'skills', 'subthreads', 'spawn_log.jsonl'),
};
export const PLAN_CHANGED_DEFAULT = '2026-12-08T04:10:00Z';
const UNITS = { 'claude-code': 'eq', 'acp-codex-personal': 'tokens', codex: 'tokens' };
const POOL_KINDS = { 'claude-code': ['fiveHour', 'weekly', 'fableWeekly'], 'acp-codex-personal': ['fiveHour', 'weekly'] };
const HOURS = { fiveHour: 5, weekly: 168, fableWeekly: 168 };
const MIN_PCT = { fiveHour: 10, weekly: 5, fableWeekly: 5 };
const LAST_N = 10;
const MIN_NORM_N = 5;
const MIN_MODEL_N = 3; // normsByModel: порог ниже — запись берётся из любой строки журнала
const ACTIVE_MS = 15 * 60e3; // лог треда менялся позже — тред ещё идёт, в норму не берём
const HEAD_BYTES = 256 * 1024;
const MIN = 60e3, HOUR = 3600e3;

// ---------- eq Claude ----------
const W = { inp: 1, cw5: 1.25, cw1: 2, cr: 0.1, out: 5 };
const MODEL_W = [['opus', 1], ['fable', 1], ['sonnet', 0.6], ['haiku', 0.2]];
export function modelWeight(model) {
  const m = String(model || '').toLowerCase();
  const hit = MODEL_W.find(([k]) => m.includes(k));
  return hit ? hit[1] : 1;
}
// Ключ normsByModel: у Claude — семейство (opus, sonnet, haiku, fable), у Codex — id модели.
export function modelKey(provider, model) {
  const m = String(model || '').toLowerCase();
  if (!m) return null;
  if (provider === 'claude-code' || provider === 'acp-claude-api') return MODEL_W.find(([k]) => m.includes(k))?.[0] ?? m;
  return m;
}
export function eqOf(u, model) {
  const cc = u.cache_creation || {};
  let cw5 = cc.ephemeral_5m_input_tokens, cw1 = cc.ephemeral_1h_input_tokens;
  if (cw5 == null && cw1 == null) { cw5 = u.cache_creation_input_tokens || 0; cw1 = 0; }
  return ((u.input_tokens || 0) * W.inp + (cw5 || 0) * W.cw5 + (cw1 || 0) * W.cw1
    + (u.cache_read_input_tokens || 0) * W.cr + (u.output_tokens || 0) * W.out) * modelWeight(model);
}

// ---------- утилиты ----------
const ms = (s) => { const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
const iso = (t) => new Date(t).toISOString();
const roundMin = (t) => Math.round(t / MIN) * MIN;
export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
const mln = (v) => v == null ? '—' : (v / 1e6).toFixed(1).replace('.', ',') + ' млн';

export function walk(root, out = []) {
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) {
      try { out.push({ path: p, mtimeMs: fs.statSync(p).mtimeMs }); } catch { /* файл исчез */ }
    }
  }
  return out;
}
function readHead(file, bytes = HEAD_BYTES) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    const lines = buf.subarray(0, n).toString('utf8').split('\n');
    if (n === bytes) lines.pop(); // последняя строка обрезана
    return lines;
  } catch { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* */ } }
}
function readLines(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n'); } catch { return []; }
}
const textOf = (c) => typeof c === 'string' ? c
  : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('\n') : '';

// ---------- снимки Usage 4 ----------
function kindOf(w) {
  if (w.kind === 'five-hour') return 'fiveHour';
  if (w.kind === 'weekly') return /fable/i.test(w.label || '') ? 'fableWeekly' : 'weekly';
  return null;
}
// Формат usage-log.jsonl ({at, providers: {id: [окна]}}) и ответ Usage 4 ({at, providers: [{id, dataAt, windows}]}).
export function normalizeSnapshot(obj) {
  const out = [];
  if (!obj || typeof obj !== 'object') return out;
  const list = Array.isArray(obj.providers)
    ? obj.providers.map((p) => ({ id: p.id, at: p.dataAt || obj.at, windows: p.windows || [] }))
    : Object.entries(obj.providers || {}).map(([id, windows]) => ({ id, at: obj.at, windows: windows || [] }));
  for (const p of list) {
    if (!POOL_KINDS[p.id]) continue;
    const at = ms(p.at);
    if (at == null) continue;
    for (const w of p.windows) {
      const kind = kindOf(w), resetsAt = ms(w.resetsAt), pct = Number(w.usedPercent);
      if (!kind || resetsAt == null || !Number.isFinite(pct)) continue;
      out.push({ provider: p.id, kind, at, pct, resetsAt });
    }
  }
  return out;
}
export function loadSnapshots(paths) {
  const files = [];
  for (const p of paths) {
    let st; try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) for (const n of fs.readdirSync(p)) { if (/\.jsonl?$/.test(n)) files.push(path.join(p, n)); }
    else files.push(p);
  }
  const snaps = [];
  for (const f of files) {
    let txt; try { txt = fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch { continue; }
    const objs = [];
    if (f.endsWith('.jsonl')) { for (const l of txt.split('\n')) { try { if (l.trim()) objs.push(JSON.parse(l)); } catch { /* */ } } }
    else { try { const o = JSON.parse(txt); objs.push(...(Array.isArray(o) ? o : [o])); } catch { /* */ } }
    for (const o of objs) snaps.push(...normalizeSnapshot(o));
  }
  return snaps;
}

// Usage 4 отдаёт целый процент: «12%» = 12,0–12,99% → делим на середину интервала. Дробный — как есть.
export const effPct = (p) => Number.isInteger(p) ? p + 0.5 : p;

// ---------- окна ----------
// Ключ окна: провайдер + вид + resetsAt до минуты; берём снимок с наибольшим процентом.
export function buildWindows(snaps, { now, planChangedAt }) {
  const by = new Map();
  for (const s of snaps) {
    if (s.at > now) continue;
    const end = roundMin(s.resetsAt), start = end - HOURS[s.kind] * HOUR;
    if (s.at < start - MIN || s.at > end + MIN) continue; // снимок не из этого окна
    const key = `${s.provider}|${s.kind}|${end}`;
    const cur = by.get(key);
    // наибольший процент; при равном — самый ранний снимок (ближе к переходу счётчика)
    if (!cur || s.pct > cur.pct || (s.pct === cur.pct && s.at < cur.at)) by.set(key, { ...s, start, end, key });
  }
  const used = [], skipped = [];
  for (const w of by.values()) {
    if (w.pct < MIN_PCT[w.kind]) { skipped.push({ ...w, why: `процент ${w.pct} < ${MIN_PCT[w.kind]}` }); continue; }
    if (w.provider === 'claude-code' && planChangedAt != null && w.start < planChangedAt) {
      skipped.push({ ...w, why: 'окно началось до смены плана' }); continue;
    }
    used.push(w);
  }
  // последние LAST_N окон по каждому пулу и виду
  const groups = {};
  for (const w of used.sort((a, b) => b.end - a.end)) {
    const g = (groups[`${w.provider}|${w.kind}`] ||= []);
    if (g.length < LAST_N) g.push(w); else skipped.push({ ...w, why: `старше ${LAST_N} последних окон` });
  }
  return { groups, skipped };
}

// ---------- логи Claude ----------
export function scanClaudeFile(file, sinceMs, seen, out) {
  for (const line of readLines(file)) {
    if (!line.includes('"usage"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const m = o.message, u = m?.usage;
    if (!u || !o.timestamp) continue;
    const t = ms(o.timestamp);
    if (t == null || t < sinceMs) continue;
    const key = `${m.id}|${o.requestId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ t, v: eqOf(u, m.model), fable: /fable/i.test(m.model || '') });
  }
  return out;
}
function claudeSessionMeta(file) {
  let start = null, text = '', cwd = '';
  for (const line of readHead(file)) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!cwd && o.cwd) cwd = o.cwd;
    if (!text && o.type === 'queue-operation' && o.operation === 'enqueue' && o.content) {
      text = textOf(o.content); start = ms(o.timestamp);
    } else if (!text && o.type === 'user' && o.message && !o.isMeta) {
      const s = textOf(o.message.content);
      if (s.trim() && !s.startsWith('<')) { text = s; start = ms(o.timestamp); }
    }
    if (text && cwd) break;
  }
  return { start, text, cwd };
}

// ---------- логи Codex ----------
// Приросты total_token_usage.total_tokens (как codex() в scan_usage.py).
export function scanCodexFile(file, sinceMs, out) {
  let prev = 0, total = 0;
  for (const line of readLines(file)) {
    if (!line.includes('token_count')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const p = e.payload || {};
    if (e.type !== 'event_msg' || p.type !== 'token_count') continue;
    const tot = p.info?.total_token_usage?.total_tokens;
    if (tot == null || !(tot > prev)) continue;
    const inc = tot - prev; prev = tot; total += inc;
    const t = ms(e.timestamp);
    if (out && t != null && t >= sinceMs) out.push({ t, v: inc });
  }
  return total;
}
function codexSessionMeta(file) {
  let start = null, text = '', cwd = '', id = path.basename(file, '.jsonl'), parent = '';
  for (const line of readHead(file)) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    const p = e.payload || {};
    if (e.type === 'session_meta') {
      id = p.id || id; parent = p.parent_thread_id || ''; cwd = p.cwd || cwd;
      start = ms(p.timestamp || e.timestamp);
    }
    if (!text && e.type === 'response_item' && p.role === 'user') {
      for (const c of p.content || []) {
        const s = (c.text || '').trimStart();
        if (s.startsWith('# ') && !s.slice(0, 200).includes('AGENTS.md')) { text = s; break; }
      }
    }
    if (text && start != null) break;
  }
  return { start, text, cwd, id, parent };
}
function codexFiles(root) {
  const seen = new Set(), out = [];
  for (const f of [...walk(path.join(root, 'sessions')), ...walk(path.join(root, 'archived_sessions'))]) {
    const b = path.basename(f.path);
    if (seen.has(b)) continue;
    seen.add(b); out.push(f);
  }
  return out;
}

// ---------- нормы ----------
// Сессии треда из state/<thread>.thread.json → sessions (пишет хук route.mjs).
export function threadSessions(stateDir, threadId) {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return [];
  try {
    const info = JSON.parse(fs.readFileSync(path.join(stateDir, threadId + '.thread.json'), 'utf8').replace(/^﻿/, ''));
    return Array.isArray(info?.sessions) ? info.sessions.filter((x) => typeof x === 'string' && /^[\w-]+$/.test(x)) : [];
  } catch { return []; }
}
// Логи сессий: <root>/<проект>/<id>.jsonl и всё под <root>/<проект>/<id>/ (субагенты: <id>/subagents/agent-*.jsonl).
export function sessionFiles(claudeRoot, ids) {
  const out = [];
  if (!ids.length) return out;
  let dirs;
  try { dirs = fs.readdirSync(claudeRoot, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(claudeRoot, e.name)); } catch { return out; }
  for (const d of dirs) {
    for (const id of ids) {
      const main = path.join(d, id + '.jsonl');
      try { out.push({ path: main, mtimeMs: fs.statSync(main).mtimeMs }); } catch { /* нет в этом проекте */ }
      walk(path.join(d, id), out);
    }
  }
  return out;
}
function promptHead(promptFile, bases) {
  if (!promptFile) return null;
  const tries = path.isAbsolute(promptFile) ? [promptFile] : bases.filter(Boolean).map((b) => path.join(b, promptFile));
  for (const p of tries) {
    try {
      const line = fs.readFileSync(p, 'utf8').replace(/^﻿/, '').split('\n').find((l) => l.trim());
      if (line) return line.trim();
    } catch { /* нет файла */ }
  }
  return null;
}
// Сессия треда: старт в [at − 1 мин, at + 15 мин]; при известном промпте — первая строка промпта в тексте.
export function matchSpawn(spawn, cands, head) {
  const at = ms(spawn.at);
  if (at == null) return { why: 'нет at' };
  let c = cands.filter((x) => x.start != null && x.start >= at - MIN && x.start <= at + 15 * MIN);
  if (head) c = c.filter((x) => x.text.slice(0, 1000).includes(head));
  else if (c.length !== 1) return { why: c.length ? `нет промпт-файла, кандидатов ${c.length}` : 'нет сессии в окне времени' };
  if (!c.length) return { why: head ? 'нет сессии с этим промптом' : 'нет сессии в окне времени' };
  c.sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at));
  return { cand: c[0] };
}

// ---------- исключённые интервалы ----------
// config.json → forecast.excludeIntervals: [{ provider, from, to, reason }]. Расход провайдера в [from, to)
// не засчитан в окно подписки и в расчёт ёмкости не идёт. Нормы на тикет считаются по всему расходу.
export function parseExcludeIntervals(list, report = []) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const from = ms(x?.from), to = ms(x?.to);
    if (!x?.provider || from == null || to == null || !(to > from)) {
      report.push(`excludeIntervals: запись пропущена — ${JSON.stringify(x)}`); continue;
    }
    out.push({ provider: x.provider, from, to, reason: x.reason || '' });
  }
  return out;
}
const isExcluded = (excl, prov, t) => excl.some((x) => x.provider === prov && t >= x.from && t < x.to);

export function calibrate(opts = {}) {
  const t0 = Date.now();
  const o = { ...DEFAULTS, ...opts, codexRoots: { ...DEFAULTS.codexRoots, ...(opts.codexRoots || {}) } };
  const now = opts.now ?? Date.now();
  const report = [];

  // конфиг: смена плана и интервалы, расход в которых не засчитан в окно подписки
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(o.configFile, 'utf8').replace(/^﻿/, '')); } catch { /* нет конфига */ }
  let planChangedAt = opts.planChangedAt;
  if (planChangedAt == null) {
    planChangedAt = ms(cfg.forecast?.planChangedAt || PLAN_CHANGED_DEFAULT);
    if (!cfg.forecast?.planChangedAt) report.push(`planChangedAt нет в config.json → ${PLAN_CHANGED_DEFAULT}`);
  }
  const excl = parseExcludeIntervals(opts.excludeIntervals ?? cfg.forecast?.excludeIntervals, report);

  // снимки: usage-log.jsonl + --snapshots
  const logFile = path.join(o.stateDir, 'usage-log.jsonl');
  const snaps = [...loadSnapshots(fs.existsSync(logFile) ? [logFile] : []), ...loadSnapshots(o.snapshots || [])];
  const { groups, skipped } = buildWindows(snaps, { now, planChangedAt });
  report.push(`Снимков окон: ${snaps.length}; окон в расчёте: ${Object.values(groups).flat().length}; отброшено: ${skipped.length}`);

  // спавны для норм
  let spawns = [];
  for (const l of readLines(o.spawnLog)) { try { if (l.trim()) spawns.push(JSON.parse(l)); } catch { /* */ } }
  // Все записи — для normsByModel; с route — ещё и для norms[роль][провайдер].
  spawns = spawns.filter((s) => UNITS[s.provider] && ms(s.at) != null && ms(s.at) <= now);
  const withRoute = spawns.filter((s) => s.route).length;

  // отсечка чтения логов по провайдеру
  const since = {};
  for (const ws of Object.values(groups)) for (const w of ws) since[w.provider] = Math.min(since[w.provider] ?? Infinity, w.start);
  const spawnSince = {};
  for (const s of spawns) spawnSince[s.provider] = Math.min(spawnSince[s.provider] ?? Infinity, ms(s.at) - MIN);

  // Claude
  const rows = { 'claude-code': [], 'acp-codex-personal': [] };
  let filesRead = 0;
  const needClaude = since['claude-code'] != null || spawnSince['claude-code'] != null;
  const claudeAll = needClaude ? walk(o.claudeRoot) : [];
  if (since['claude-code'] != null) {
    const seen = new Set();
    for (const f of claudeAll) if (f.mtimeMs >= since['claude-code']) { scanClaudeFile(f.path, since['claude-code'], seen, rows['claude-code']); filesRead++; }
  }
  // Codex Personal (и Enterprise только для норм)
  const codexAll = {};
  for (const [prov, root] of Object.entries(o.codexRoots)) {
    if (since[prov] == null && spawnSince[prov] == null) continue;
    codexAll[prov] = codexFiles(root);
    if (since[prov] != null && rows[prov]) {
      for (const f of codexAll[prov]) if (f.mtimeMs >= since[prov]) { scanCodexFile(f.path, since[prov], rows[prov]); filesRead++; }
    }
  }

  // ёмкость
  const pools = {}, detail = [];
  for (const [prov, kinds] of Object.entries(POOL_KINDS)) {
    pools[prov] = { unit: UNITS[prov] };
    for (const kind of kinds) {
      const caps = [];
      for (const w of groups[`${prov}|${kind}`] || []) {
        let spend = 0, cut = 0;
        for (const r of rows[prov]) {
          if (!(r.t >= w.start && r.t <= w.at && (kind !== 'fableWeekly' || r.fable))) continue;
          if (isExcluded(excl, prov, r.t)) cut += r.v; else spend += r.v;
        }
        if (!(spend > 0)) { skipped.push({ ...w, why: 'в логах нет расхода за окно' }); continue; }
        const cap = spend / effPct(w.pct) * 100;
        caps.push(cap);
        detail.push(`${prov} ${kind}: ${iso(w.start).slice(0, 16)}Z → снимок ${iso(w.at).slice(0, 16)}Z, ${w.pct}% = ${mln(spend)} ${UNITS[prov]} → ёмкость ${mln(cap)}`
          + (cut > 0 ? `; исключено ${mln(cut)} ${UNITS[prov]} (excludeIntervals)` : ''));
      }
      pools[prov][kind] = caps.length
        ? { value: Math.round(median(caps)), points: caps.length, min: Math.round(Math.min(...caps)), max: Math.round(Math.max(...caps)) }
        : null;
    }
  }
  report.push(...detail);
  for (const s of skipped) report.push(`отброшено: ${s.provider} ${s.kind} до ${iso(s.end).slice(0, 16)}Z (${s.pct}%) — ${s.why}`);

  // нормы
  const norms = {}, normsByModel = {}, normLines = [];
  if (spawns.length) {
    const claudeCands = (claudeAll || []).filter((f) => spawnSince['claude-code'] != null && f.mtimeMs >= spawnSince['claude-code']
      && !f.path.includes(`${path.sep}subagents${path.sep}`))
      .map((f) => ({ ...claudeSessionMeta(f.path), file: f.path, mtimeMs: f.mtimeMs }));
    const codexCands = {};
    for (const [prov, files] of Object.entries(codexAll)) {
      codexCands[prov] = files.filter((f) => spawnSince[prov] != null && f.mtimeMs >= spawnSince[prov])
        .map((f) => ({ ...codexSessionMeta(f.path), file: f.path, mtimeMs: f.mtimeMs }));
    }
    const vals = {}, byModel = {};
    let matched = 0, active = 0, bySessions = 0;
    const unmatched = [];
    for (const s of spawns) {
      let spend = 0, last = 0;
      // 1) Claude: по sessions треда — точная связь, без угадывания по времени и промпту.
      const sFiles = s.provider === 'claude-code' ? sessionFiles(o.claudeRoot, threadSessions(o.stateDir, s.thread_id)) : [];
      if (sFiles.length) {
        const r = [], seen = new Set();
        for (const f of sFiles) { scanClaudeFile(f.path, 0, seen, r); last = Math.max(last, f.mtimeMs); }
        spend = r.reduce((a, x) => a + x.v, 0);
        bySessions++;
      } else {
      // 2) иначе — по времени запуска и первой строке промпта.
      const cands = s.provider === 'claude-code' ? claudeCands : codexCands[s.provider] || [];
      const head = promptHead(s.prompt_file, [...new Set(cands.map((c) => c.cwd)), process.cwd()]);
      const { cand, why } = matchSpawn(s, cands, head);
      if (!cand) { unmatched.push(`${s.thread_id} (${s.provider}): ${why}`); continue; }
      last = cand.mtimeMs;
      if (s.provider === 'claude-code') {
        const dir = path.join(path.dirname(cand.file), path.basename(cand.file, '.jsonl'));
        const files = [cand.file, ...walk(dir).map((f) => { last = Math.max(last, f.mtimeMs); return f.path; })];
        const r = [], seen = new Set();
        for (const f of files) scanClaudeFile(f, 0, seen, r);
        spend = r.reduce((a, x) => a + x.v, 0);
      } else {
        // сессия и её дочерние сессии (parent_thread_id)
        const all = codexCands[s.provider], ids = new Set([cand.id]);
        let grew = true;
        while (grew) { grew = false; for (const c of all) if (c.parent && ids.has(c.parent) && !ids.has(c.id)) { ids.add(c.id); grew = true; } }
        for (const c of all) if (ids.has(c.id)) { spend += scanCodexFile(c.file, 0, null); last = Math.max(last, c.mtimeMs); }
      }
      }
      matched++;
      if (now - last < ACTIVE_MS) { active++; continue; }
      if (s.route) ((vals[s.route] ||= {})[s.provider] ||= []).push(spend);
      const mk = modelKey(s.provider, s.model);
      if (mk) ((byModel[s.provider] ||= {})[mk] ||= []).push(spend);
    }
    for (const [role, byProv] of Object.entries(vals)) {
      for (const [prov, a] of Object.entries(byProv)) {
        normLines.push(`норма ${role} × ${prov}: n=${a.length}, медиана ${mln(median(a))} ${UNITS[prov]}${a.length < MIN_NORM_N ? ` — меньше ${MIN_NORM_N}, не пишем` : ''}`);
        if (a.length >= MIN_NORM_N) (norms[role] ||= {})[prov] = { median: Math.round(median(a)), n: a.length };
      }
    }
    for (const [prov, byM] of Object.entries(byModel)) {
      for (const [mk, a] of Object.entries(byM)) {
        normLines.push(`норма модели ${prov} × ${mk}: n=${a.length}, медиана ${mln(median(a))} ${UNITS[prov]}${a.length < MIN_MODEL_N ? ` — меньше ${MIN_MODEL_N}, не пишем` : ''}`);
        if (a.length >= MIN_MODEL_N) (normsByModel[prov] ||= {})[mk] = { median: Math.round(median(a)), n: a.length };
      }
    }
    report.push(`Нормы: записей ${spawns.length} (с route ${withRoute}), связано с логом ${matched} (по sessions ${bySessions}), ещё идут ${active}, не связано ${unmatched.length}`);
    report.push(...normLines, ...unmatched.map((u) => `не связано: ${u}`));
  } else report.push('Нормы: в spawn_log.jsonl нет записей');

  const result = { updatedAt: iso(now), pools, norms, normsByModel };
  const elapsedMs = Date.now() - t0;
  report.push(`Файлов логов прочитано: ${filesRead}; время: ${(elapsedMs / 1000).toFixed(1)} с`);
  return { result, report, elapsedMs };
}

function parseArgs(argv) {
  const a = { dry: false, snapshots: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--dry') a.dry = true;
    else if (k === '--snapshots') a.snapshots.push(argv[++i]);
    else if (k === '--now') a.now = ms(argv[++i]);
    else if (k === '--plan-changed-at') a.planChangedAt = ms(argv[++i]);
    else throw new Error(`Неизвестный аргумент: ${k}`);
  }
  if (a.snapshots.some((s) => !s)) throw new Error('--snapshots требует путь');
  if (Number.isNaN(a.now) || a.now === null) throw new Error('--now: нужна дата ISO');
  if (a.planChangedAt === null) throw new Error('--plan-changed-at: нужна дата ISO');
  return a;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) {
    console.error(e.message + '\nЗапуск: node calibrate.mjs [--dry] [--snapshots <файл или папка>] [--now ISO]');
    process.exit(1);
  }
  const { result, report } = calibrate(args);
  console.log(report.join('\n'));
  console.log(JSON.stringify(result, null, 2));
  if (!args.dry) {
    const file = path.join(DEFAULTS.stateDir, 'capacity.json');
    fs.mkdirSync(DEFAULTS.stateDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(result, null, 2) + '\n');
    fs.renameSync(file + '.tmp', file);
    console.log(`Записано: ${file}`);
  }
}
