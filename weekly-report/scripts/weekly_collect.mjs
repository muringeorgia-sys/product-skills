#!/usr/bin/env node
// Параллельный сбор данных недельного отчёта: Redash (API) + Jira (jira_cli) -> data.json.
// Только чтение. Без новых зависимостей (Node 18+, fetch). Ключи не печатаются и не пишутся в файлы.
//
// Запуск из корня проекта Mashina.kg:
//   node ~/.claude/skills/weekly-report/scripts/weekly_collect.mjs [--week-start ГГГГ-ММ-ДД] [--out <папка>] [--fresh] [--no-redash] [--no-jira]
//
// Неделя: пн-вс; по умолчанию последняя полная до сегодня (Asia/Bishkek).
// Результат: <out>/data.json (по умолчанию tmp/weekly_<вс>/) и кэш tmp/weekly_cache/<пн>.json.
// Повторный запуск за ту же неделю берёт кэш; --fresh - собрать заново. Кэш пишется только без ошибок.
// Какие запросы - references/weekly-steps.md (таблица показателей) и references/inputs.md.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execSync } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

const PROJECT = path.resolve(opt('--project') || process.cwd());
const REDASH = 'https://redash.mashina.kg';
const JIRA_CLI = path.join(PROJECT, '03_scripts', 'stable', 'jira_cli', 'jira.mjs');

// ---------- даты (Asia/Bishkek, UTC+6, без перехода на летнее время) ----------
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
const todayBishkek = () => iso(new Date(Date.now() + 6 * 3600e3));
function lastFullWeekStart() {
  const t = todayBishkek();
  const dow = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7; // пн=0
  return addDays(t, -dow - 7);
}
const weekStart = opt('--week-start') || lastFullWeekStart();
if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || (new Date(weekStart + 'T00:00:00Z').getUTCDay() !== 1)) {
  console.error('--week-start должен быть понедельником в формате ГГГГ-ММ-ДД'); process.exit(1);
}
const weekEnd = addDays(weekStart, 6);
const prevStart = addDays(weekStart, -7);
const prevEnd = addDays(weekStart, -1);
const prevMonthStart = (() => { const d = new Date(weekEnd + 'T00:00:00Z'); return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))); })();

const OUT = path.resolve(opt('--out') || path.join(PROJECT, 'tmp', `weekly_${weekEnd}`));
const CACHE = path.join(PROJECT, 'tmp', 'weekly_cache', `${weekStart}.json`);

// ---------- кэш ----------
if (!flag('--fresh') && fs.existsSync(CACHE)) {
  const t0 = Date.now();
  const cached = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  cached.meta = { ...cached.meta, from_cache: true, cache_file: CACHE, read_at: new Date().toISOString() };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(cached, null, 1));
  console.log(`кэш: ${CACHE}\ndata.json: ${path.join(OUT, 'data.json')} (${Date.now() - t0} мс). Заново - флаг --fresh.`);
  process.exit(0);
}

// ---------- Redash ----------
const userEnv = (k) => process.env[k] || execSync(`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('${k}','User')"`).toString().trim();
let RKEY;
const key = () => RKEY ||= userEnv('REDASH_API_KEY');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function rd(method, p, body) {
  const r = await fetch(REDASH + p, {
    method, headers: { Authorization: 'Key ' + key(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`Redash ${r.status} ${method} ${p}`);
  return r.json();
}

// Запросы недельного отчёта (таблица показателей в references/weekly-steps.md; ограничения - SKILL.md).
// Не берём: активные объявления (268/271), новых платящих 336 (не исключает promo_bonus и cashback),
// парсер Lalafo 549 (в шаблоне с 12.10 его нет).
const DAILY = { from: prevMonthStart, to: weekEnd }; // от начала прошлого месяца: месяц-к-дате и сравнение
const WEEKS = { from: prevStart, to: weekEnd };       // текущая и предыдущая неделя
const Q = [
  { id: 430, name: 'Новые аккаунты по дням', params: { from_date: DAILY.from, to_date: DAILY.to } },
  { id: 348, name: 'Новые объявления (авто), по дням', params: { date_from: DAILY.from, date_to: DAILY.to, granularity: 'day', category_group: 'car' } },
  { id: 326, name: 'Выручка, платящие, ARPPU по неделям', params: { date_from: WEEKS.from, date_to: WEEKS.to, period: 'week' } },
  { id: 364, name: 'Структура выручки по дням', params: { date_from: DAILY.from, date_to: DAILY.to } },
  { id: 536, name: 'Пополнения по дням', params: { from_date: DAILY.from, to_date: DAILY.to } },
  { id: 438, name: 'DAU приложений по дням', params: { from_date: DAILY.from } },
  { id: 303, name: 'Автоотчёты по типам по дням', params: { from_date: DAILY.from, to_date: DAILY.to } },
];

async function runQuery(q) {
  const t0 = Date.now();
  let j = await rd('POST', `/api/queries/${q.id}/results`, { parameters: q.params, max_age: 0 });
  let resultId = j.query_result?.id;
  const deadline = Date.now() + 150000;
  while (!resultId) {
    if (!j.job) throw new Error('нет job в ответе Redash');
    if (j.job.status === 4) throw new Error('запрос завершился ошибкой: ' + String(j.job.error).slice(0, 200));
    if (j.job.status === 3) { resultId = j.job.query_result_id; break; }
    if (Date.now() > deadline) throw new Error('таймаут 150 с');
    await sleep(2000);
    j = await rd('GET', `/api/jobs/${j.job.id}`);
  }
  const res = j.query_result || (await rd('GET', `/api/query_results/${resultId}`)).query_result;
  return { id: q.id, name: q.name, params: q.params, url: `${REDASH}/queries/${q.id}`, retrieved_at: res.retrieved_at, rows: res.data.rows, row_count: res.data.rows.length, ms: Date.now() - t0 };
}

async function collectRedash() {
  const settled = await Promise.allSettled(Q.map(runQuery));
  const queries = {}, errors = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') queries[String(Q[i].id)] = s.value;
    else errors.push({ source: `redash:${Q[i].id}`, name: Q[i].name, error: s.reason?.message || String(s.reason) });
  });
  return { queries, errors };
}

// ---------- Jira: jira_cli как дочерний процесс, только чтение ----------
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') ? '\t' : ',');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}

const JIRA = [
  { name: 'epics', label: 'Эпики PRODUCT (статус, релиз)', jql: 'project = PRODUCT AND issuetype = Epic AND updated >= -120d', fields: 'key,summary,status,fixVersions' },
  { name: 'mash_no_epic', label: 'Задачи MASH без эпика в релизах', jql: 'project = MASH AND fixVersion is not EMPTY AND parent is EMPTY AND issuetype != Epic AND updated >= -60d', fields: 'key,summary,status,issuetype,fixVersions' },
];

async function jiraSearch(j, tmpDir) {
  const t0 = Date.now();
  const f = path.join(tmpDir, `jira_${j.name}.csv`);
  await run(process.execPath, [JIRA_CLI, 'search', j.jql, '--fields', j.fields, '--out', f], { timeout: 120000, windowsHide: true });
  const rows = parseCsv(fs.readFileSync(f, 'utf8')).map((r) => ({ ...r, fixVersions: r.fixVersions ? r.fixVersions.split(';') : [] }));
  fs.rmSync(f, { force: true });
  return { name: j.name, label: j.label, jql: j.jql, rows, row_count: rows.length, ms: Date.now() - t0 };
}

async function jiraVersions(tmpDir) {
  const t0 = Date.now();
  const f = path.join(tmpDir, 'jira_versions.json');
  await run(process.execPath, [JIRA_CLI, 'rest', 'GET', '/rest/api/3/project/PRODUCT/versions', '--out', f], { timeout: 120000, windowsHide: true });
  const v = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.rmSync(f, { force: true });
  const rows = (Array.isArray(v) ? v : v.values || []).map((x) => ({ id: x.id, name: x.name, releaseDate: x.releaseDate || null, released: !!x.released, archived: !!x.archived }));
  return { name: 'versions_PRODUCT', label: 'Версии PRODUCT', rows, row_count: rows.length, ms: Date.now() - t0 };
}

async function collectJira() {
  if (!fs.existsSync(JIRA_CLI)) return { jira: {}, errors: [{ source: 'jira', error: `нет jira_cli: ${JIRA_CLI} (запусти из корня проекта или --project)` }] };
  const tmpDir = fs.mkdtempSync(path.join(PROJECT, 'tmp', 'weekly_jira_'));
  const tasks = [...JIRA.map((j) => jiraSearch(j, tmpDir)), jiraVersions(tmpDir)];
  const names = [...JIRA.map((j) => 'jira:' + j.name), 'jira:versions_PRODUCT'];
  const settled = await Promise.allSettled(tasks);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  const jira = {}, errors = [];
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') jira[s.value.name] = s.value;
    else errors.push({ source: names[i], error: String(s.reason?.stderr || s.reason?.message || s.reason).slice(0, 300) });
  });
  return { jira, errors };
}

// ---------- сбор ----------
const t0 = Date.now();
fs.mkdirSync(path.join(PROJECT, 'tmp'), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const [rdRes, jrRes] = await Promise.all([
  flag('--no-redash') ? { queries: {}, errors: [] } : collectRedash().catch((e) => ({ queries: {}, errors: [{ source: 'redash', error: e.message }] })),
  flag('--no-jira') ? { jira: {}, errors: [] } : collectJira().catch((e) => ({ jira: {}, errors: [{ source: 'jira', error: e.message }] })),
]);

const data = {
  meta: {
    week_start: weekStart, week_end: weekEnd, prev_week_start: prevStart, prev_week_end: prevEnd, daily_from: DAILY.from,
    collected_at: new Date().toISOString(), tz: 'Asia/Bishkek', from_cache: false, total_ms: Date.now() - t0,
    note: 'Только чтение. Не включено: активные объявления (268/271), новые платящие 336, парсер 549 - см. SKILL.md.',
  },
  redash: rdRes.queries,
  jira: jrRes.jira,
  errors: [...rdRes.errors, ...jrRes.errors],
};
fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(data, null, 1));
if (!data.errors.length) {
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(data, null, 1));
}

const sum = (o) => Object.values(o).map((x) => `${x.id ?? x.name}:${x.row_count}`).join(' ');
console.log(`неделя ${weekStart}..${weekEnd}, ${data.meta.total_ms} мс`);
console.log(`Redash: ${sum(data.redash) || '-'}`);
console.log(`Jira: ${sum(data.jira) || '-'}`);
console.log(data.errors.length ? `ОШИБКИ (${data.errors.length}), кэш не записан:\n` + data.errors.map((e) => `- ${e.source}: ${e.error}`).join('\n') : `кэш: ${CACHE}`);
console.log(`data.json: ${path.join(OUT, 'data.json')}`);
process.exit(data.errors.length ? 3 : 0);
