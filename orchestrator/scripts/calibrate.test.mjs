// Тест calibrate.mjs на искусственных логах и снимках. Настоящие логи не читает.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calibrate, buildWindows, normalizeSnapshot, eqOf, median, effPct } from './calibrate.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-test-'));
const P = (...a) => path.join(tmp, ...a);
const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const H = 3600e3;
let n = 0;
const ok = (name) => { n++; console.log('ok', name); };

try {
  // --- eq и медиана ---
  assert.equal(eqOf({ input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 40 }, 'claude-opus-5-5'), 100 + 50 + 100 + 50);
  assert.equal(eqOf({ input_tokens: 0, output_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 10 }, cache_creation_input_tokens: 10 }, 'claude-sonnet-5-5'), 20 * 0.6);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(effPct(12), 12.5); // целый процент Usage 4 = 12,0–12,99%
  assert.equal(effPct(12.3), 12.3); // дробный — как есть
  ok('eq и медиана');

  // --- окна: порог процента, смена плана, максимум процента ---
  const pc = Date.parse('2026-12-08T04:00:00Z');
  const snap = (at, provider, kind, label, pct, resetsAt) => ({ at, providers: { [provider]: [{ kind, label, usedPercent: pct, resetsAt }] } });
  const s = [
    snap('2026-12-08T06:00:00Z', 'claude-code', 'five-hour', 'Current session', 9, '2026-12-08T09:00:00.4Z'), // ниже порога…
    snap('2026-12-08T07:30:00Z', 'claude-code', 'five-hour', 'Current session', 20, '2026-12-08T09:00:00Z'), // то же окно, 20%, позже
    snap('2026-12-08T07:00:00Z', 'claude-code', 'five-hour', 'Current session', 20, '2026-12-08T08:59:59.6Z'), // …а это то же окно, 20%, раньше
    snap('2026-12-08T02:00:00Z', 'claude-code', 'five-hour', 'Current session', 40, '2026-12-08T05:00:00Z'), // до смены плана
    snap('2026-12-08T07:00:00Z', 'claude-code', 'weekly', 'Weekly limit', 30, '2026-12-11T11:00:00Z'), // смена плана внутри недели
    snap('2026-12-08T07:00:00Z', 'claude-code', 'weekly', 'Fable', 4, '2026-12-11T11:00:00Z'), // Fable ниже 5
    snap('2026-12-08T07:00:00Z', 'acp-codex-personal', 'five-hour', '5 часов', 9, '2026-12-08T09:00:00Z'),
  ].flatMap(normalizeSnapshot);
  assert.equal(s.find((x) => x.pct === 4).kind, 'fableWeekly');
  const { groups, skipped } = buildWindows(s, { now: Date.parse('2026-12-08T08:00:00Z'), planChangedAt: pc });
  assert.deepEqual(Object.keys(groups), ['claude-code|fiveHour']);
  assert.equal(groups['claude-code|fiveHour'].length, 1);
  assert.equal(groups['claude-code|fiveHour'][0].pct, 20);
  assert.equal(groups['claude-code|fiveHour'][0].at, Date.parse('2026-12-08T07:00:00Z')); // при равном проценте — самый ранний
  assert.equal(skipped.filter((w) => /смены плана/.test(w.why)).length, 2);
  assert.equal(skipped.filter((w) => /процент/.test(w.why)).length, 2);
  ok('окна: порог, смена плана, макс. процент, самый ранний при равном');

  // --- полный расчёт на искусственных логах ---
  // Claude: три окна 5 ч после смены плана, расход 12,5/25/50 млн eq при 12,5% → ёмкость 100/200/400 млн; медиана 200.
  const claudeRows = [];
  const ends = ['2026-12-08T10:00:00Z', '2026-12-08T15:00:00Z', '2026-12-08T20:00:00Z'];
  const spends = [12.5e6, 25e6, 50e6];
  ends.forEach((e, i) => {
    const t = new Date(Date.parse(e) - 3 * H).toISOString(); // внутри окна, до снимка
    // output × 5 × opus 1 = spends[i]
    claudeRows.push({ type: 'assistant', timestamp: t, requestId: `r${i}`, message: { id: `m${i}`, model: 'claude-opus-5-5', usage: { output_tokens: spends[i] / 5 } } });
    // дубль той же строки — не считать
    claudeRows.push({ type: 'assistant', timestamp: t, requestId: `r${i}`, message: { id: `m${i}`, model: 'claude-opus-5-5', usage: { output_tokens: spends[i] / 5 } } });
    // расход после снимка — не считать
    claudeRows.push({ type: 'assistant', timestamp: new Date(Date.parse(e) - 0.5 * H).toISOString(), requestId: `x${i}`, message: { id: `x${i}`, model: 'claude-opus-5-5', usage: { output_tokens: 1e6 } } });
  });
  // расход Fable — для fableWeekly: 5 млн eq при 5% → 100 млн
  claudeRows.push({ type: 'assistant', timestamp: '2026-12-12T12:00:00Z', requestId: 'f', message: { id: 'f', model: 'claude-fable-5-2', usage: { output_tokens: 1e6 } } });
  put(P('claude', 'proj', 'sess-a.jsonl'), jl(claudeRows));

  // Codex Personal: окно 5 ч, 30 млн токенов при 60% → 50 млн
  put(P('codex', 'sessions', '2026', '12', '08', 'rollout-1.jsonl'), jl([
    { type: 'session_meta', timestamp: '2026-12-08T05:00:00Z', payload: { id: 'c1', timestamp: '2026-12-08T05:00:00Z' } },
    { type: 'event_msg', timestamp: '2026-12-08T05:30:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 10e6 } } } },
    { type: 'event_msg', timestamp: '2026-12-08T06:30:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 30e6 } } } },
    { type: 'event_msg', timestamp: '2026-12-08T09:30:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 99e6 } } } },
  ]));

  const snapsFile = P('snaps.jsonl');
  put(snapsFile, jl([
    ...ends.map((e) => snap(new Date(Date.parse(e) - H).toISOString(), 'claude-code', 'five-hour', 'Current session', 12.5, e)), // дробный — делим как есть
    snap('2026-12-08T03:00:00Z', 'claude-code', 'five-hour', 'Current session', 50, '2026-12-08T06:00:00Z'), // до смены плана
    snap('2026-12-12T13:00:00Z', 'claude-code', 'weekly', 'Fable', 5, '2026-12-18T11:00:00Z'),
    snap('2026-12-08T07:00:00Z', 'acp-codex-personal', 'five-hour', '5 часов', 60, '2026-12-08T09:00:00Z'),
  ]));

  // Журнал запусков: 5 тредов route=code → сессии Claude по промпту; один без сессии.
  const spawn = [];
  for (let i = 0; i < 6; i++) {
    const at = `2026-12-09T0${i}:00:00Z`;
    const prompt = P('work', `T${i}.md`);
    put(prompt, `# T${i}: тикет ${i}\n\nтекст\n`);
    spawn.push({ at, thread_id: `thr_${i}`, provider: 'claude-code', model: 'claude-sonnet-5-5', route: 'code', prompt_file: prompt });
    if (i === 5) continue; // сессии нет
    const start = new Date(Date.parse(at) + 10e3).toISOString();
    put(P('claude', 'proj', `s${i}.jsonl`), jl([
      { type: 'queue-operation', operation: 'enqueue', timestamp: start, content: `# T${i}: тикет ${i}\n\nтекст` },
      { type: 'user', timestamp: start, cwd: P('work'), message: { role: 'user', content: 'x' } },
      { type: 'assistant', timestamp: start, requestId: `q${i}`, message: { id: `n${i}`, model: 'claude-sonnet-5-5', usage: { output_tokens: (i + 1) * 1e6 } } },
    ]));
    // субагент треда тоже считается
    put(P('claude', 'proj', `s${i}`, 'subagents', 'agent-1.jsonl'), jl([
      { type: 'assistant', timestamp: start, requestId: `sq${i}`, message: { id: `sn${i}`, model: 'claude-haiku-5-5', usage: { output_tokens: 1e6 } } },
    ]));
  }
  // сессия-обманка в то же время с другим промптом
  put(P('claude', 'proj', 'other.jsonl'), jl([{ type: 'queue-operation', operation: 'enqueue', timestamp: '2026-12-09T00:00:05Z', content: '# Другое' }]));
  put(P('spawn_log.jsonl'), jl(spawn));
  // все логи «старые» по mtime относительно now → тред не считается активным
  const old = new Date('2026-12-09T06:00:00Z');
  const touch = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) touch(p); else fs.utimesSync(p, old, old); } };
  touch(P('claude')); touch(P('codex'));

  const { result } = calibrate({
    now: Date.parse('2026-12-14T00:00:00Z'),
    planChangedAt: pc,
    snapshots: [snapsFile],
    stateDir: P('state'),
    claudeRoot: P('claude'),
    codexRoots: { 'acp-codex-personal': P('codex'), codex: P('no-codex') },
    spawnLog: P('spawn_log.jsonl'),
    configFile: P('no-config.json'),
  });
  const cc = result.pools['claude-code'];
  assert.equal(cc.unit, 'eq');
  assert.deepEqual(cc.fiveHour, { value: 200e6, points: 3, min: 100e6, max: 400e6 });
  assert.equal(cc.weekly, null);
  const fab = Math.round(5e6 / 5.5 * 100); // целый 5% → 5,5
  assert.deepEqual(cc.fableWeekly, { value: fab, points: 1, min: fab, max: fab });
  const cx = result.pools['acp-codex-personal'];
  assert.equal(cx.unit, 'tokens');
  const cxv = Math.round(30e6 / 60.5 * 100); // целый 60% → 60,5
  assert.deepEqual(cx.fiveHour, { value: cxv, points: 1, min: cxv, max: cxv });
  assert.equal(cx.weekly, null);
  ok('ёмкость: медиана, points, min, max, Fable, Codex, целый процент + 0,5');

  // нормы: тред i = (i+1) млн × 5 × 0,6 + субагент 1 млн × 5 × 0,2 = 3(i+1) + 1 млн eq → 4,7,10,13,16; медиана 10
  assert.deepEqual(result.norms, { code: { 'claude-code': { median: 10e6, n: 5 } } });
  ok('нормы: медиана по роли × провайдеру, n ≥ 5');

  // меньше 5 записей — норм нет
  put(P('spawn_log4.jsonl'), jl(spawn.slice(0, 4)));
  const r4 = calibrate({ now: Date.parse('2026-12-14T00:00:00Z'), planChangedAt: pc, snapshots: [], stateDir: P('state'),
    claudeRoot: P('claude'), codexRoots: { 'acp-codex-personal': P('codex'), codex: P('no-codex') }, spawnLog: P('spawn_log4.jsonl'), configFile: P('no-config.json') });
  assert.deepEqual(r4.result.norms, {});
  assert.equal(r4.result.pools['claude-code'].fiveHour, null);
  ok('нормы: n < 5 → пусто; нет снимков → null');

  // --- normsByModel: все записи журнала (с route и без), порог 3; ключ Claude — семейство ---
  assert.deepEqual(result.normsByModel, { 'claude-code': { sonnet: { median: 10e6, n: 5 } } });
  assert.equal(r4.result.normsByModel['claude-code'].sonnet.n, 4); // 4 ≥ 3 — пишется, хотя norms пусто
  ok('normsByModel: медиана по модели, порог 3');

  // --- связь треда с сессией через state/<thread>.thread.json → sessions ---
  // Три треда Opus без route и без промпта (по времени не связать): сессии в другом проекте, вторая сессия и субагент тоже считаются.
  const spawnS = [];
  for (let i = 0; i < 4; i++) {
    const at = `2026-12-10T0${i}:00:00Z`;
    spawnS.push({ at, thread_id: `thr_s${i}`, provider: 'claude-code', model: 'claude-opus-5-5', route: null });
    put(P('state2', `thr_s${i}.thread.json`), JSON.stringify({ parent: 'thr_root', environmentId: 'env', sessions: [`sid-${i}-a`, `sid-${i}-b`] }));
    const row = (id, model, out) => ({ type: 'assistant', timestamp: '2026-12-10T05:00:00Z', requestId: id, message: { id, model, usage: { output_tokens: out } } });
    put(P('claude2', 'other-proj', `sid-${i}-a.jsonl`), jl([row(`a${i}`, 'claude-opus-5-5', (i + 1) * 1e6)]));      // 5(i+1) млн eq
    put(P('claude2', 'other-proj', `sid-${i}-b.jsonl`), jl([row(`b${i}`, 'claude-opus-5-5', 1e6)]));                // + 5 млн
    put(P('claude2', 'other-proj', `sid-${i}-a`, 'subagents', 'agent-x.jsonl'), jl([row(`c${i}`, 'claude-sonnet-5-5', 1e6)])); // + 3 млн
  }
  // Codex без route: 2 записи — меньше 3, в normsByModel не попадает
  for (let i = 0; i < 2; i++) spawnS.push({ at: `2026-12-10T0${i}:00:00Z`, thread_id: `thr_c${i}`, provider: 'acp-codex-personal', model: 'gpt-6.2-sol', route: null });
  put(P('spawn_s.jsonl'), jl(spawnS));
  const oldS = new Date('2026-12-10T06:00:00Z');
  for (const d of [P('claude2')]) (function t(x) { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); if (e.isDirectory()) t(p); else fs.utimesSync(p, oldS, oldS); } })(d);
  // тред 3 ещё идёт: лог менялся за 5 мин до now → не в норме
  const nowS = Date.parse('2026-12-11T00:00:00Z');
  fs.utimesSync(P('claude2', 'other-proj', 'sid-3-b.jsonl'), new Date(nowS - 5 * 60e3), new Date(nowS - 5 * 60e3));
  const rs = calibrate({ now: nowS, planChangedAt: pc, snapshots: [], stateDir: P('state2'), claudeRoot: P('claude2'),
    codexRoots: { 'acp-codex-personal': P('no-codex'), codex: P('no-codex') }, spawnLog: P('spawn_s.jsonl'), configFile: P('no-config.json') });
  // треды 0..2: 5(i+1) + 5 + 3 = 13, 18, 23 млн eq → медиана 18
  assert.deepEqual(rs.result.normsByModel, { 'claude-code': { opus: { median: 18e6, n: 3 } } });
  assert.deepEqual(rs.result.norms, {});
  assert.ok(rs.report.some((l) => /по sessions 4/.test(l) && /ещё идут 1/.test(l)), rs.report.join('\n'));
  ok('sessions: связь по thread.json, вторая сессия и субагенты, незаконченный тред исключён, Codex < 3 не пишется');

  // --- excludeIntervals: расход в [from, to) не идёт в ёмкость; только свой провайдер; нормы не меняются ---
  // Claude, окно 05:00–10:00Z, снимок 09:00Z, 12,5%. Расход, млн eq: 06:00 — 12,5; 07:00 — 5 (from, исключён);
  // 07:30 — 25 (исключён); 08:00 — 2,5 (to, считается). Без исключения 45 → 360 млн; с ним 15 → 120 млн.
  const rowE = (t, id, out) => ({ type: 'assistant', timestamp: t, requestId: id, message: { id, model: 'claude-opus-5-5', usage: { output_tokens: out } } });
  put(P('claude3', 'proj', 'sess-e.jsonl'), jl([
    rowE('2026-12-09T06:00:00Z', 'e1', 2.5e6), rowE('2026-12-09T07:00:00Z', 'e2', 1e6),
    rowE('2026-12-09T07:30:00Z', 'e3', 5e6), rowE('2026-12-09T08:00:00Z', 'e4', 0.5e6),
  ]));
  // Codex Personal: 30 млн токенов в 07:30Z при 60% → интервал Claude его не трогает
  put(P('codex3', 'sessions', 'rollout-e.jsonl'), jl([
    { type: 'session_meta', timestamp: '2026-12-09T05:00:00Z', payload: { id: 'ce', timestamp: '2026-12-09T05:00:00Z' } },
    { type: 'event_msg', timestamp: '2026-12-09T07:30:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 30e6 } } } },
  ]));
  // журнал: 3 треда Opus, расход треда 1 целиком внутри интервала — в норме остаётся
  const spawnE = [];
  for (let i = 0; i < 3; i++) {
    spawnE.push({ at: `2026-12-09T07:1${i}:00Z`, thread_id: `thr_e${i}`, provider: 'claude-code', model: 'claude-opus-5-5', route: null });
    put(P('state3', `thr_e${i}.thread.json`), JSON.stringify({ sessions: [`sid-e${i}`] }));
    put(P('claude3', 'proj', `sid-e${i}.jsonl`), jl([rowE('2026-12-09T07:20:00Z', `n${i}`, (i + 1) * 1e6)])); // 5, 10, 15 млн eq
  }
  put(P('spawn_e.jsonl'), jl(spawnE));
  const snapsE = P('snaps-e.jsonl');
  put(snapsE, jl([
    snap('2026-12-09T09:00:00Z', 'claude-code', 'five-hour', 'Current session', 12.5, '2026-12-09T10:00:00Z'),
    snap('2026-12-09T09:00:00Z', 'acp-codex-personal', 'five-hour', '5 часов', 60, '2026-12-09T10:00:00Z'),
  ]));
  const interval = { provider: 'claude-code', from: '2026-12-09T07:00:00Z', to: '2026-12-09T08:00:00Z', reason: 'тест' };
  put(P('config-e.json'), JSON.stringify({ forecast: { planChangedAt: '2026-12-08T04:00:00Z',
    excludeIntervals: [interval, { provider: 'claude-code', from: 'не дата', to: '2026-12-09T08:00:00Z' }, { from: '2026-12-09T07:00:00Z', to: '2026-12-09T08:00:00Z' }] } }));
  const optsE = { now: Date.parse('2026-12-10T00:00:00Z'), snapshots: [snapsE], stateDir: P('state3'), claudeRoot: P('claude3'),
    codexRoots: { 'acp-codex-personal': P('codex3'), codex: P('no-codex') }, spawnLog: P('spawn_e.jsonl') };
  const oldE = new Date('2026-12-09T09:30:00Z');
  for (const d of [P('claude3'), P('codex3')]) (function t(x) { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name); if (e.isDirectory()) t(p); else fs.utimesSync(p, oldE, oldE); } })(d);
  // треды журнала тоже лежат в окне: 5 + 10 + 15 = 30 млн eq, все внутри интервала
  const e0 = calibrate({ ...optsE, planChangedAt: pc, configFile: P('no-config.json') });
  assert.equal(e0.result.pools['claude-code'].fiveHour.value, (45e6 + 30e6) / 12.5 * 100); // без исключения
  const e1 = calibrate({ ...optsE, configFile: P('config-e.json') }); // интервал и смена плана из конфига
  assert.deepEqual(e1.result.pools['claude-code'].fiveHour, { value: 120e6, points: 1, min: 120e6, max: 120e6 });
  assert.ok(e1.report.some((l) => /claude-code fiveHour/.test(l) && /исключено 60,0 млн eq/.test(l)), e1.report.join('\n'));
  assert.equal(e1.report.filter((l) => /excludeIntervals: запись пропущена/.test(l)).length, 2); // плохая дата, нет провайдера
  const e2 = calibrate({ ...optsE, planChangedAt: pc, configFile: P('config-e.json') }); // --plan-changed-at не отключает интервалы
  assert.equal(e2.result.pools['claude-code'].fiveHour.value, 120e6);
  const e3 = calibrate({ ...optsE, planChangedAt: pc, configFile: P('no-config.json'), excludeIntervals: [{ ...interval, provider: 'acp-codex-personal' }] });
  assert.equal(e3.result.pools['claude-code'].fiveHour.value, 600e6); // чужой провайдер — Claude без изменений
  assert.equal(e3.result.pools['acp-codex-personal'].fiveHour, null); // весь расход Codex исключён → точки нет
  const cxe = Math.round(30e6 / 60.5 * 100);
  for (const r of [e0, e1]) assert.equal(r.result.pools['acp-codex-personal'].fiveHour.value, cxe);
  for (const r of [e0, e1]) assert.deepEqual(r.result.normsByModel, { 'claude-code': { opus: { median: 10e6, n: 3 } } }); // нормы — по всему расходу
  ok('excludeIntervals: границы [from, to), свой провайдер, из конфига и из opts, нормы не меняются');

  console.log(`Все тесты пройдены: ${n}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
