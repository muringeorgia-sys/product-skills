// Повторы и читабельность PRD без модели (решение PO 30.11.2026, «один факт - одно место»).
//   повторы с HTML  - пункт сравнения «сейчас / будет» (before_after.json) пересказан в PRD: блокирует сдачу;
//   повторы между разделами - одно правило в use cases, разделе 3 и разделе 6: предупреждение;
//   читабельность - длинные предложения, пункты, ячейки: предупреждение.
const fs = require('fs');

const LIM = { sentence: 25, item: 45, cell: 200, caption: 8 };
const STOP = new Set(('и в во на с со к ко по о об от до из за для при без под над не ни но а или же ли бы то это этот эта эти тот та те как что чтобы если когда где там тут уже ещё еще только все всё весь его её их он она они мы вы ты я так также тоже есть был была были будет будут может можно нужно сразу один одна одно после перед через между выше ниже более менее больше меньше каждый каждая каждое любой любая любое свой своя своё свои'
).split(/\s+/));

const digits = (s) => s.replace(/(\d)[\s  ](?=\d{3}(?!\d))/g, '$1');
const plain = (s) => digits(String(s ?? ''))
  .replace(/<!--.*?-->/g, ' ').replace(/`[^`]*`/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_#>]+/g, ' ').replace(/ё/gi, 'е');
const words = (s) => (plain(s).toLowerCase().match(/[\p{L}\p{N}%]+/gu) || []);
const stem = (w) => (/^\d/.test(w) ? w : w.length > 6 ? w.slice(0, 6) : w);
function tokens(s) {
  const out = new Set();
  for (const w of words(s)) {
    if (/^\d+$/.test(w) && w.length < 2) continue;
    if (!/^\d/.test(w) && (w.length < 3 || STOP.has(w))) continue;
    out.add(stem(w));
  }
  return out;
}
const nums = (s) => new Set((plain(s).match(/\d[\d,.]*%?/g) || []).filter((n) => n.replace(/\D/g, '').length >= 2));
const wordCount = (s) => words(s).filter((w) => /\p{L}|\d/u.test(w)).length;

// Пункты сравнения: то, что видит читатель HTML.
function htmlUnits(ba) {
  const u = [];
  const add = (where, text) => { if (text && typeof text === 'string' && !text.startsWith('data:')) u.push({ where, text }); };
  for (const s of String(ba.intro || '').split(/(?<=[.!?])\s+/)) add('вступление', s);
  (ba.summary || []).forEach((r, i) => add(`итог ${i + 1}`, r.next)); // «сейчас» - контекст, не повтор
  (ba.outside || []).forEach((r, i) => { add(`вне экранов ${i + 1}`, r.what); });
  for (const sc of ba.screens || []) {
    (sc.points || []).forEach((p, i) => add(`${sc.id} пункт ${i + 1}`, p));
    (sc.changes || []).forEach((c, i) => add(`${sc.id} правка ${i + 1}`, c.text));
  }
  return u.map((x) => ({ ...x, tok: tokens(x.text), num: nums(x.text) })).filter((x) => x.tok.size >= 5);
}

// Разделы PRD: предложения с номером строки.
function prdSections(text) {
  const lines = text.split(/\r?\n/);
  const sec = {};
  let cur = null;
  let fence = false;
  lines.forEach((line, i) => {
    const h = line.match(/^## (\d)\./);
    if (h) { cur = Number(h[1]); sec[cur] = []; return; }
    if (/^## /.test(line)) { cur = /Приложение\.\s*Текст/i.test(line) ? 'T' : null; if (cur) sec.T = []; return; }
    if (/^(```|````)/.test(line.trim())) { fence = !fence; return; }
    if (fence || cur === null || /^!\[/.test(line.trim()) || /^\s*<!--/.test(line)) return;
    sec[cur].push({ n: i + 1, line });
  });
  return sec;
}

function sentences(rows) {
  const out = [];
  for (const { n, line } of rows) {
    if (/^\s*\|?\s*[-:]+\s*(\|\s*[-:]+\s*)+\|?\s*$/.test(line)) continue; // разделитель таблицы
    const parts = /^\s*\|/.test(line) ? line.split('|').slice(1, -1) : [line];
    for (const p of parts) {
      for (const s of p.split(/(?<=[.!?;])\s+(?=[\p{Lu}\d«(])|<br>/u)) {
        const t = s.trim();
        if (t) out.push({ n, text: t, tok: tokens(t), num: nums(t) });
      }
    }
  }
  return out;
}

const shared = (a, b) => { let k = 0; for (const x of a) if (b.has(x)) k++; return k; };

// Пункт HTML (5+ значимых слов) пересказан в предложении PRD: 4+ общих слова и 60% слов пункта,
// либо все числа пункта (2+) и 3+ общих слова.
function isRepeat(h, s) {
  const k = shared(h.tok, s.tok);
  if (k >= 4 && k / h.tok.size >= 0.6) return true;
  if (h.num.size >= 2 && [...h.num].every((x) => s.num.has(x)) && k >= 3) return true;
  return false;
}

function dupsWithHtml(sec, ba) {
  // use cases и критерии приёмки пересказывают экран по смыслу жанра; повтор ищем в контексте и правилах.
  const prd = [2, 3].flatMap((n) => (sec[n] ? sentences(sec[n]).map((s) => ({ ...s, sec: n })) : []));
  const hits = [];
  for (const h of htmlUnits(ba)) {
    const s = prd.find((p) => isRepeat(h, p));
    if (s) hits.push(`строка ${s.n} (раздел ${s.sec}) повторяет HTML «${h.where}»: ${h.text.slice(0, 90)}`);
  }
  return hits;
}

// Одно правило в двух разделах: 5+ общих слов и Жаккар 0,6.
function dupsBetween(sec) {
  const groups = [[1, 'use cases'], [3, 'раздел 3'], [6, 'раздел 6']]
    .filter(([n]) => sec[n]).map(([n, name]) => ({ name, s: sentences(sec[n]).filter((x) => x.tok.size >= 5) }));
  const hits = [];
  for (let a = 0; a < groups.length; a++) {
    for (let b = a + 1; b < groups.length; b++) {
      for (const x of groups[a].s) {
        const y = groups[b].s.find((z) => { const k = shared(x.tok, z.tok); return k >= 5 && k / (x.tok.size + z.tok.size - k) >= 0.6; });
        if (y) hits.push(`${groups[a].name} строка ${x.n} = ${groups[b].name} строка ${y.n}: ${x.text.slice(0, 80)}`);
      }
    }
  }
  return hits;
}

// Цитирование UI-текста из приложения разрешено R6: исключаем цитату из поиска повторов.
function withoutUiQuotes(sec) {
  const normalize = (s) => plain(s).trim().replace(/^[«"]|[»"]$/g, '').trim().toLowerCase();
  const texts = new Set();
  let textColumn = -1;
  const rows = sec.T || [];
  const tableCells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((s) => s.trim());
  for (let i = 0; i < rows.length; i++) {
    const { line } = rows[i];
    if (!/^\s*\|/.test(line)) { textColumn = -1; continue; }
    const cells = tableCells(line);
    const next = rows[i + 1]?.line || '';
    const separator = /^\s*\|/.test(next) ? tableCells(next) : [];
    if (separator.length === cells.length && separator.every((s) => /^:?-{3,}:?$/.test(s))) {
      textColumn = cells.findIndex((s) => normalize(s) === 'текст');
      i++; // подтверждённая строка-разделитель
      continue;
    }
    if (textColumn >= 0 && cells[textColumn]) texts.add(normalize(cells[textColumn]));
  }
  const out = {};
  for (const [n, rows] of Object.entries(sec)) {
    out[n] = rows.map((r) => ({ ...r, line: r.line.replace(/«([^»]+)»|"([^"\n]+)"/g,
      (quote, a, b) => texts.has(normalize(a || b)) ? '' : quote) }));
  }
  return out;
}

function readability(sec) {
  const hits = [];
  for (const n of [1, 2, 3, 4, 6]) {
    for (const { n: ln, line } of sec[n] || []) {
      if (/^\s*\|/.test(line)) {
        if (/^\s*\|?\s*[-:]+\s*(\|\s*[-:]+\s*)+\|?\s*$/.test(line)) continue;
        for (const c of line.split('|').slice(1, -1)) {
          // Текст в обратных кавычках (события, параметры, адреса) читатель тоже читает - считаем его (09.12.2026).
          const len = plain(c.replace(/`([^`]*)`/g, '$1')).replace(/<br>/g, ' ').trim().length;
          if (len > LIM.cell) hits.push(`раздел ${n} строка ${ln}: ячейка ${len} знаков, лимит ${LIM.cell}`);
        }
        continue;
      }
      const wc = wordCount(line);
      if (/^\s*(\d+\.|-)\s+/.test(line) && wc > LIM.item) hits.push(`раздел ${n} строка ${ln}: пункт ${wc} слов, лимит ${LIM.item}`);
      for (const s of plain(line).split(/(?<=[.!?])\s+(?=[\p{Lu}\d«])/u)) {
        const w = wordCount(s);
        if (w > LIM.sentence) hits.push(`раздел ${n} строка ${ln}: предложение ${w} слов, лимит ${LIM.sentence}`);
      }
    }
  }
  return hits;
}

// Подписи сравнения до 8 слов: сводка «будет», вне экранов, пункты над парой.
function longCaptions(ba) {
  const out = [];
  const add = (where, t) => { const w = wordCount(t || ''); if (w > LIM.caption) out.push(`${where}: ${w} слов, лимит ${LIM.caption}`); };
  (ba.summary || []).forEach((r, i) => add(`итог ${i + 1}`, r.next));
  (ba.outside || []).forEach((r, i) => add(`вне экранов ${i + 1}`, r.what));
  for (const sc of ba.screens || []) (sc.points || []).forEach((p, i) => add(`${sc.id} пункт ${i + 1}`, p));
  return out;
}

function analyze(prdText, ba) {
  const sec = prdSections(prdText);
  const facts = withoutUiQuotes(sec);
  return {
    html: ba ? dupsWithHtml(facts, ba) : null,
    captions: ba ? longCaptions(ba) : [],
    between: dupsBetween(facts),
    read: readability(sec),
  };
}

const readBa = (p) => (p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);

module.exports = { analyze, readBa, LIM };
