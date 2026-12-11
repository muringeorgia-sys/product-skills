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

// Лимиты - из settings.json скилла (правятся в панели bb «Конвейер PRD»), слова - проза разделов 1-4.
// Таблицы в лимит слов не входят (решение PO 09.12.2026): правила с условиями пишут таблицами.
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
// Блоки кода: ограждения ``` и ~~~ любой длины от 3; закрывает ограждение того же знака не короче открывающего.
function codeMask(lines) {
  const mask = [];
  let fence = null;
  for (const line of lines) {
    const m = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (!fence && m) { fence = m[1]; mask.push(true); continue; }
    if (fence && m && m[1][0] === fence[0] && m[1].length >= fence.length && !line.trim().slice(m[1].length).trim()) { fence = null; mask.push(true); continue; }
    mask.push(Boolean(fence));
  }
  return mask;
}
// Таблица: строка с «|» и строкой-разделителем под ней (внешние черты необязательны) и строки до пустой; строка, начатая с «|», - тоже таблица.
const SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
function tableMask(lines, code = codeMask(lines)) {
  const mask = lines.map((l, i) => !code[i] && /^\s*\|/.test(l));
  for (let i = 0; i + 1 < lines.length; i++) {
    if (code[i] || !lines[i].includes('|') || !SEP.test(lines[i + 1]) || !lines[i + 1].includes('|')) continue;
    for (let j = i; j < lines.length && !code[j] && lines[j].trim() && lines[j].includes('|'); j++) mask[j] = true;
  }
  return mask;
}
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

// Слоп-линт (решение PO 09.12.2026, разбор S10_26.11-09.12/Требования-читаемость_разбор-скилла-prd_2026-12-09.md).
// Коды T-N в тексте и столбец номеров в приложении «Текст» - блокер (R7, решение PO 01.12.2026).
// Код T-N - блокер при признаке ссылки на текст: слово интерфейса (текст, ошибка, кнопка, пуш…) в 3 словах перед кодом,
// код в скобках или в списке кодов, диапазон «T-85 - T-104»; рядом «модель» или признаков нет - предупреждение.
// Коды ищутся и в `…`, кроме блоков кода. Остальное - предупреждения для писателя и критика: «, а не», «не меняет» (R5),
// хвосты-обоснования в разделе 3, строки с 2+ ссылками на пункты «3.N» (R6). Для них тексты в «…» и `…` не проверяются.
const SLOP_CAP = 8;
const TCODE = /(^|[^\p{L}\p{N}_-])T-\d+/gu;
const UI_WORD = /(текст|ошибк|тост|кнопк|пуш|push|sms|смс|окн|экран|информер|заголов|подпис|надпис|сообщени|плашк|баннер|copy)/i;
function slopLint(lines) {
  const found = { tcode: [], tcodeMaybe: [], textNumbers: [], contrast: [], nochange: [], reason: [], refs: [] };
  const code = codeMask(lines);
  const table = tableMask(lines, code);
  const known = new Set(lines.map((l, i) => (code[i] ? null : l.match(/^#{3,}\s+(3\.\d+)\b/)?.[1])).filter(Boolean));
  let section = 0;
  let appendix = false;
  let refTotal = 0;
  lines.forEach((line, i) => {
    if (code[i]) return;
    const head = line.match(/^## (\d)\./);
    if (head) { section = Number(head[1]); appendix = false; return; }
    if (/^## /.test(line)) { section = 0; appendix = /Приложение/i.test(line); return; }
    const at = `строка ${i + 1}: ${line.trim().slice(0, 120)}`;
    if (appendix) {
      if (table[i]) {
        const c = cells(line);
        const isHeader = i + 1 < lines.length && SEP.test(lines[i + 1]);
        if ((isHeader && c.some((x) => /^(№|#|N|No\.?|Номер|Код|ID)$/i.test(x))) || c.some((x) => /^`?T-\d+`?$/.test(x))) found.textNumbers.push(at);
      }
      return;
    }
    if (!section) return;
    const noUrl = line.replace(/<!--.*?-->/g, ' ').replace(/https?:\/\/\S+/g, ' ');
    const codes = [...noUrl.matchAll(TCODE)];
    if (codes.length) {
      const strong = codes.some((m) => {
        const pre = noUrl.slice(0, m.index + m[1].length);
        const post = noUrl.slice(m.index + m[1].length);
        const before = pre.split(/\s+/).filter(Boolean).slice(-3).join(' ');
        if (/модел/i.test(before)) return false;
        const inParens = /\(\s*`?$/.test(pre);
        const inList = /T-\d+`?\s*,\s*`?$/.test(pre) || /^T-\d+`?\s*,\s*`?T-\d+/.test(post);
        const range = /T-\d+`?\s*[-–—]\s*`?$/.test(pre) || /^T-\d+`?\s*[-–—]\s*`?T-\d+/.test(post);
        return UI_WORD.test(before) || inParens || inList || range;
      });
      (strong ? found.tcode : found.tcodeMaybe).push(at);
    }
    const bare = noUrl.replace(/`[^`]*`/g, ' ');
    const own = bare.replace(/«[^»]*»/g, ' ').replace(/"[^"\n]*"/g, ' ');
    if (/,\s+а\s+не\s/i.test(own)) found.contrast.push(at);
    if (/(^|[^\p{L}])не\s+меня(ет|ется|ются|ют)(?![\p{L}])/iu.test(own) || /ничего не меня/i.test(own)) found.nochange.push(at);
    if (section === 3 && /(^|[\s,:;(-])(поэтому|иначе|чтобы)(?=[\s,])/i.test(own)) found.reason.push(at);
    const refs = /верси|\bv\d/i.test(own) ? [] : [...own.matchAll(/(?:\(|п\.\s*|пп\.\s*|по\s+|см\.\s*|,\s*|-\s*)(3\.\d+)(?![.\d])/g)]
      .filter((m) => !known.size || known.has(m[1]));
    refTotal += refs.length;
    if (refs.length >= 2) found.refs.push(`${refs.length} ссылки, ${at}`);
  });
  const cap = (arr) => (arr.length > SLOP_CAP ? [...arr.slice(0, SLOP_CAP), `… и ещё ${arr.length - SLOP_CAP}`] : arr);
  const problems = [];
  if (found.tcode.length) problems.push(`коды T-N в тексте: ${found.tcode.length} строк - заменить самим текстом интерфейса в кавычках (R7):\n  ${cap(found.tcode).join('\n  ')}`);
  if (found.textNumbers.length) problems.push(`столбец номеров в приложении «Текст»: ${found.textNumbers.length} строк - убрать столбец (R7):\n  ${cap(found.textNumbers).join('\n  ')}`);
  const warn = [
    ...cap(found.tcodeMaybe).map((x) => `похоже на код T-N без признаков ссылки на текст: если это код текста - замени текстом в кавычках (R7) - ${x}`),
    ...cap(found.contrast).map((x) => `слоп «, а не»: оставь одно утверждение - ${x}`),
    ...cap(found.nochange).map((x) => `слоп «не меняет» (R5): оставь, только если защищает от ошибки разработчика - ${x}`),
    ...cap(found.reason).map((x) => `слоп хвост-обоснование в разделе 3: убери, если не меняет решения - ${x}`),
    ...cap(found.refs).map((x) => `слоп ссылки на пункты (R6): скажи факт или собери правило в таблицу - ${x}`),
  ];
  const summary = `слоп-линт, строк: коды T-N ${found.tcode.length} (+ похожих ${found.tcodeMaybe.length}), номера в «Тексте» ${found.textNumbers.length}, «, а не» ${found.contrast.length}, «не меняет» ${found.nochange.length}, хвосты-обоснования ${found.reason.length}, 2+ ссылки на пункты ${found.refs.length}; всего ссылок на пункты ${refTotal}`;
  return { problems, warn, summary };
}

// Кандидаты R1 - предупреждения для критика, не автоматические блокеры.
function documentWarnings(lines, sections) {
  const hits = [];
  let header = true;
  let section = 0;
  lines.forEach((line, i) => {
    if (/^##\s/.test(line)) header = false;
    if (/^##\s/.test(line)) section = Number(line.match(/^##\s+(\d+)\./)?.[1] || 0);
    const clean = line.replace(/<!--.*?-->/g, '').trim();
    const labels = /(?:^|[|·]\s*)\*{0,2}(?:Дата|Статус|Автор|Версия|Релиз|Confluence|Jira|Материалы)\*{0,2}\s*:/i;
    if (header && labels.test(clean)) hits.push(`R1: служебная строка шапки, строка ${i + 1}: ${clean.slice(0, 160)}`);
    // Штатная схема раздела 4 - часть PRD, а не служебный путь к материалам.
    const pathText = section === 4
      ? clean.replace(/!\[[^\]\n]*\]\(\.excalidraw\/[^)\s]+\.png\)/gi, '')
      : clean;
    const withoutUrls = pathText.replace(/https?:\/\/[^\s<>"')]+/gi, '');
    const absolutePath = /(?:^|[^\p{L}])(?:C:[\\/]|\/Users\/|~\/|04_outputs(?:[\\/]|\b)|tmp\/)/iu;
    const relativeFile = /(?:^|[^\p{L}\p{N}_])(?:\.{1,2}[\\/])?(?:[\p{L}\p{N}_.@-]+[\\/])+[\p{L}\p{N}_.@-]+\.[a-z0-9]{1,10}(?=$|[^\p{L}\p{N}_])/iu;
    if (absolutePath.test(withoutUrls) || relativeFile.test(withoutUrls))
      hits.push(`R1: локальный путь, строка ${i + 1}: ${clean.slice(0, 160)}`);
    if (/^(?:#{1,6}\s*)?\*{0,2}Основа\*{0,2}\s*:/i.test(clean))
      hits.push(`R1: строка «Основа», строка ${i + 1}: ${clean.slice(0, 160)}`);
    if (/^(?:#{1,6}\s*)?\*{0,2}(?:Журнал изменений|История изменений|История версий|Changelog)(?:\*{0,2})(?:\s|:|$)/i.test(clean))
      hits.push(`R1: журнал изменений, строка ${i + 1}: ${clean.slice(0, 160)}`);
  });
  if (!(sections[2] || []).some((line) => /^\s*\*\*Цель:\*\*\s*\S/.test(line)))
    hits.push('R10: нет строки **Цель:** в разделе 2 «Контекст»; применимость блокера определяет критик по прогнозу или заявленному эффекту');
  return hits;
}

function check(prdPath, mode, baPath) {
  const limit = LIMITS[mode] || LIMITS.lite;
  const lines = fs.readFileSync(prdPath, 'utf8').split(/\r?\n/);
  const sections = {};
  const code = codeMask(lines);
  const table = tableMask(lines, code);
  let current = 0;
  lines.forEach((line, i) => {
    if (code[i]) return;
    const head = line.match(/^## (\d)\./);
    if (head) { current = Number(head[1]); sections[current] = []; return; }
    if (/^## /.test(line)) { current = 0; return; } // приложение «Текст» - вне разделов и лимита
    if (!current) return;
    if (/^!\[/.test(line.trim())) return; // картинка схемы
    sections[current].push({ line, table: table[i] });
  });
  const problems = [];
  let total = 0;
  let tables = 0;
  for (let n = 1; n <= 6; n++) {
    if (!sections[n]) { problems.push(`нет раздела ${n}`); continue; }
    const words = countWords(sections[n].filter((x) => !x.table).map((x) => x.line));
    const inTables = countWords(sections[n].filter((x) => x.table).map((x) => x.line));
    if (n <= 4) { total += words; tables += inTables; }
    console.log(`раздел ${n}: ${words} слов${inTables ? `, в таблицах ${inTables}` : ''}${n > 4 ? ' (вне лимита)' : ''}`);
  }
  console.log(`разделы 1-4: ${total} слов, лимит ${limit.words}`);
  console.log(`таблицы разделов 1-4: ${tables} слов (вне лимита)`);
  if (total > limit.words) problems.push(`разделы 1-4: ${total} слов, лимит ${limit.words}`);
  const s6 = (sections[6] || []).map((x) => x.line);
  const rows = (sections[6] || []).filter((x) => x.table && /^\d+$/.test(cells(x.line)[0] || '')).length;
  const criteria = rows || s6.filter((l) => /^\s*(\d+\.|-)\s+/.test(l)).length;
  console.log(`критериев приёмки: ${criteria}, лимит ${limit.criteria}`);
  if (criteria > limit.criteria) problems.push(`критериев приёмки ${criteria}, лимит ${limit.criteria}`);
  const raw = lines.join('\n');
  for (const n of [4, 5, 'TEXT']) {
    if (raw.includes(open(n)) && !raw.includes(close(n))) problems.push(`раздел ${n}: метка не заменена`);
  }
  if (/```mermaid/.test(raw)) problems.push('найден mermaid');
  for (const hit of findNotes(raw)) problems.push(`вопрос или допущение, строка ${hit}`);
  const slop = slopLint(lines);
  problems.push(...slop.problems);
  // Один факт - одно место (решение PO 30.11.2026): повтор HTML блокирует сдачу, остальное - предупреждения.
  const ba = baPath || path.join(path.dirname(prdPath), `${path.basename(prdPath, '.md')}_материалы`, 'before_after.json');
  const r = dups.analyze(raw, dups.readBa(ba));
  if (r.html) {
    console.log(`повторов с HTML: ${r.html.length}`);
    if (r.html.length) problems.push(`повторов с HTML: ${r.html.length} - убрать из PRD или сократить пункт HTML до 8 слов:\n  ${r.html.join('\n  ')}`);
  } else console.log('повторов с HTML: не проверено, нет before_after.json');
  const warn = [
    ...r.between.map((x) => `повтор между разделами: ${x}`),
    ...documentWarnings(lines, Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v.map((x) => x.line)]))),
    ...r.read.map((x) => `читабельность: ${x}`),
    ...r.captions.map((x) => `подпись HTML длиннее 8 слов: ${x}`),
    ...slop.warn,
  ];
  console.log(`повторов между разделами: ${r.between.length}, длинных мест: ${r.read.length}, подписей HTML длиннее 8 слов: ${r.captions.length}`);
  console.log(slop.summary);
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
