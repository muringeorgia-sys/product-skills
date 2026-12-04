#!/usr/bin/env node
// Сборка и проверка PRD без модели.
//   node prd_tools.js assemble <prd.md> <папка материалов>   (можно запускать повторно)
//   node prd_tools.js check <prd.md> [lite|full] [--ba <before_after.json>]  (по умолчанию lite;
//        before_after.json по умолчанию - <Фича>_материалы/ рядом с PRD)
//   node prd_tools.js notes <файл> [файл...]                 (вопросы и допущения перед «грузи»)
const fs = require('fs');
const path = require('path');
const dups = require('./prd_dups');
const xc = require('./prd_xcheck');

// Лимиты - из settings.json скилла (правятся в панели bb «Конвейер PRD»), слова - разделы 1-4.
const LIMITS = (() => {
  const dflt = { lite: { words: 600, criteria: 8 }, full: { words: 1200, criteria: 12 } };
  try {
    const p = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'settings.json'), 'utf8')).params;
    const v = (k, d) => (Number.isFinite(p?.[k]?.value) ? p[k].value : d);
    return {
      lite: { words: v('prd.lite.words', dflt.lite.words), criteria: v('prd.lite.criteria', dflt.lite.criteria) },
      full: { words: v('prd.full.words', dflt.full.words), criteria: v('prd.full.criteria', dflt.full.criteria) },
    };
  } catch {
    return dflt;
  }
})();
const open = (n) => `<!-- SECTION_${n} -->`;
const close = (n) => `<!-- /SECTION_${n} -->`;

// Вопросы и допущения в документе: правило «Чистый документ» в prd-template.md.
const NOTE_MARKS = [
  /допущени/i,
  /открыт\S*\s+вопрос/i,
  /под вопросом/i,
  /(?<![\p{L}\p{N}])TBD(?![\p{L}\p{N}])/u,
  /\?{2,}/,
  /(нужно|надо|требуется|необходимо|следует)\s+(уточнить|проверить|подтвердить|сверить|выяснить)/i,
  /требует\S*\s+уточнени/i,
  /уточняется|уточняются/i,
  /сверить\s+(на\s+(preprod|проде)|с\s+(бэкенд|дизайн|SEO|маркетинг|юрист))/i,
];

function findNotes(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const clean = line.replace(/data:[^\s"')]+/g, ''); // картинки внутри HTML
    if (NOTE_MARKS.some((re) => re.test(clean))) hits.push(`${i + 1}: ${clean.trim().slice(0, 160)}`);
  });
  return hits;
}

function notes(files) {
  let found = 0;
  for (const file of files) {
    const hits = findNotes(fs.readFileSync(file, 'utf8'));
    found += hits.length;
    if (hits.length) console.log(`${file}\n  ${hits.join('\n  ')}`);
  }
  console.log(found ? `Найдено строк: ${found}` : 'OK');
  if (found) process.exit(1);
}

// Раздел вставляется между открывающей и закрывающей меткой.
// Повторный запуск заменяет содержимое между метками свежим section_N.md.
function assemble(prdPath, dir) {
  let text = fs.readFileSync(prdPath, 'utf8');
  const report = [];
  for (const n of [4, 5, 'TEXT']) {
    const part = path.join(dir, `section_${String(n).toLowerCase()}.md`);
    if (!text.includes(open(n))) { report.push(`раздел ${n}: метки нет, пропущен`); continue; }
    if (!fs.existsSync(part)) { report.push(`раздел ${n}: нет файла ${part}`); continue; }
    const body = `${open(n)}\n${fs.readFileSync(part, 'utf8').trim()}\n${close(n)}`;
    const start = text.indexOf(open(n));
    const end = text.indexOf(close(n));
    text = end > start
      ? text.slice(0, start) + body + text.slice(end + close(n).length)
      : text.replace(open(n), body);
    report.push(`раздел ${n}: вставлен`);
  }
  fs.writeFileSync(prdPath, text);
  console.log(report.join('\n'));
}

function countWords(lines) {
  return lines.join(' ').replace(/<!--.*?-->/g, ' ').replace(/[`*_#|>\-]+/g, ' ')
    .split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function check(prdPath, mode, baPath) {
  const limit = LIMITS[mode] || LIMITS.lite;
  const lines = fs.readFileSync(prdPath, 'utf8').split(/\r?\n/);
  const sections = {};
  let current = 0;
  let inFence = false;
  for (const line of lines) {
    const head = line.match(/^## (\d)\./);
    if (head) { current = Number(head[1]); sections[current] = []; continue; }
    if (/^## /.test(line)) { current = 0; continue; } // приложение «Текст» - вне разделов и лимита
    if (/^(```|````)/.test(line.trim())) { inFence = !inFence; continue; }
    if (inFence || !current) continue;
    if (/^!\[/.test(line.trim())) continue; // картинка схемы
    sections[current].push(line);
  }
  const problems = [];
  let total = 0;
  for (let n = 1; n <= 6; n++) {
    if (!sections[n]) { problems.push(`нет раздела ${n}`); continue; }
    const words = countWords(sections[n]);
    if (n <= 4) total += words;
    console.log(`раздел ${n}: ${words} слов${n > 4 ? ' (вне лимита)' : ''}`);
  }
  console.log(`разделы 1-4: ${total} слов, лимит ${limit.words}`);
  if (total > limit.words) problems.push(`разделы 1-4: ${total} слов, лимит ${limit.words}`);
  const s6 = sections[6] || [];
  const rows = s6.filter((l) => /^\s*\|\s*\d+\s*\|/.test(l)).length;
  const criteria = rows || s6.filter((l) => /^\s*(\d+\.|-)\s+/.test(l)).length;
  console.log(`критериев приёмки: ${criteria}, лимит ${limit.criteria}`);
  if (criteria > limit.criteria) problems.push(`критериев приёмки ${criteria}, лимит ${limit.criteria}`);
  const raw = lines.join('\n');
  for (const n of [4, 5, 'TEXT']) {
    if (raw.includes(open(n)) && !raw.includes(close(n))) problems.push(`раздел ${n}: метка не заменена`);
  }
  if (/```mermaid/.test(raw)) problems.push('найден mermaid');
  for (const hit of findNotes(raw)) problems.push(`вопрос или допущение, строка ${hit}`);
  // Один факт - одно место (решение PO 30.11.2026): повтор HTML блокирует сдачу, остальное - предупреждения.
  const ba = baPath || path.join(path.dirname(prdPath), `${path.basename(prdPath, '.md')}_материалы`, 'before_after.json');
  const r = dups.analyze(raw, dups.readBa(ba));
  if (r.html) {
    console.log(`повторов с HTML: ${r.html.length}`);
    if (r.html.length) problems.push(`повторов с HTML: ${r.html.length} - убрать из PRD или сократить пункт HTML до 8 слов:\n  ${r.html.join('\n  ')}`);
  } else console.log('повторов с HTML: не проверено, нет before_after.json');
  const warn = [
    ...r.between.map((x) => `повтор между разделами: ${x}`),
    ...r.quotes.map((x) => `цитата из «Текст»: ${x}`),
    ...r.read.map((x) => `читабельность: ${x}`),
    ...r.captions.map((x) => `подпись HTML длиннее 8 слов: ${x}`),
  ];
  console.log(`повторов между разделами: ${r.between.length}, цитат из «Текст»: ${r.quotes.length}, длинных мест: ${r.read.length}, подписей HTML длиннее 8 слов: ${r.captions.length}`);
  if (warn.length) console.log('ПРЕДУПРЕЖДЕНИЯ (сдачу не блокируют, поправь, где просто):\n- ' + warn.join('\n- '));
  if (problems.length) { console.log('ПРОБЛЕМЫ:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('OK');
}

const argv = process.argv.slice(2);
const bi = argv.indexOf('--ba');
const baArg = bi >= 0 ? argv.splice(bi, 2)[1] : null;
const [cmd, a, b] = argv;
if (cmd === 'assemble' && a && b) assemble(a, b);
else if (cmd === 'check' && a) check(a, b, baArg);
else if (cmd === 'notes' && a) notes(process.argv.slice(3));
// Сверка фактов между PRD одного эпика (решение PO Р14, 30.11.2026): цены, ставки, сроки, релизы, задачи, названия, события.
else if (cmd === 'xcheck' && a && b) { const res = xc.xcheck(argv.slice(1)); console.log(xc.toMarkdown(res)); process.exitCode = res.count > 0 ? 1 : 0; }
else { console.log('Использование: prd_tools.js assemble <prd.md> <папка> | check <prd.md> [lite|full] [--ba <json>] | notes <файл> [файл...] | xcheck <prd.md> <prd.md> [...]'); process.exit(2); }
