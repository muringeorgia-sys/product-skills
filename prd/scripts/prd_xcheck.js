// xcheck - сверка фактов между PRD одного эпика без модели (решение PO Р14, 30.11.2026).
// Сверяет не смысл, а факты: числа сущностей, даты релизов, названия задач, названия в «ёлочках» и компаний,
// события аналитики и параметры. Лучше пропустить, чем зашуметь.
// Node, CommonJS, без зависимостей.
//   node xcheck.js a.md b.md c.md [--json out.json]     код выхода 1, если расхождений > 0
const fs = require('fs');
const path = require('path');

// ---------- общее ----------
const PREP = new Set(['в', 'во', 'на', 'по', 'с', 'со', 'к', 'и', 'для', 'у', 'от', 'до', 'из', 'за', 'о', 'об']);
const NEG = new Set(['не', 'нет', 'без']);
const norm = (s) => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[„“”"'«»`]/g, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// ---------- чтение ----------
function load(p) {
  const raw = fs.readFileSync(p, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  const lines = [];
  let fence = false;
  raw.forEach((t, i) => {
    if (/^\s*```/.test(t)) { fence = !fence; return; }
    if (fence) return;
    lines.push({ n: i + 1, t });
  });
  const base = path.basename(p, path.extname(p));
  const head = raw.slice(0, 25).join('\n');
  let epic = (head.match(/Эпик[:*\s]+(?:\[)?(PRODUCT-\d+)/i) || [])[1] || null;
  if (!epic && /^\d{3,4}$/.test(base)) epic = 'PRODUCT-' + base;
  const h1 = (raw.find((l) => /^#\s+/.test(l)) || '').replace(/^#\s+/, '').trim();
  const label = epic ? epic.replace(/^PRODUCT-/, '') : base;
  const hr = head.match(/Релиз[:*\s]+(\d{2}\.\d{2}(?:\.\d{4})?)/i);
  const hrLine = hr ? raw.slice(0, 25).findIndex((l) => l.includes(hr[0])) + 1 : 0;
  return { path: p, label, epic, title: h1, lines, headerRelease: hr ? hr[1] : null, headerReleaseLine: hrLine };
}

// очистка строки: ссылки, картинки, разметка; код сохраняем отдельно
function clean(t) {
  return t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ').replace(/\*\*|__/g, '').replace(/\\\|/g, '¦');
}

// ---------- 1. числа сущностей ----------
const ENT = [
  [/^ставк/, 'ставка'], [/^взнос/, 'взнос'], [/^пп$/, 'взнос'], [/^первонач/, 'взнос'], [/^комисс/, 'комиссия'],
  [/^наценк/, 'наценка'], [/^кешбэк|^кэшбэк|^кешбек/, 'кешбэк'], [/^скидк/, 'скидка'],
  [/^(цена|цены|цене|цену|ценой)$/, 'цена'], [/^стоимост/, 'стоимость'], [/^платеж/, 'платёж'],
  [/^бюджет/, 'бюджет'], [/^штраф/, 'штраф'], [/^тариф/, 'тариф'], [/^лимит/, 'лимит'], [/^срок|^сроки/, 'срок'],
];
const PCT_ENT = new Set(['ставка', 'взнос', 'комиссия', 'наценка', 'кешбэк', 'скидка']);
const MONEY_ENT = new Set(['цена', 'стоимость', 'взнос', 'платёж', 'бюджет', 'штраф', 'тариф', 'комиссия', 'лимит']);
const NUM = '\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+(?:[.,]\\d+)?';
const RE_PCT = new RegExp(`(${NUM})(?:\\s*[–—-]\\s*(${NUM}))?\\s*%`, 'gu');
const RE_MONEY = new RegExp(`(${NUM})(?:\\s*[–—-]\\s*(${NUM}))?\\s*(тыс\\.?|млн\\.?)?\\s*(сом[\\p{L}]*|⃀|KGS)`, 'gu');
const RE_TERM = new RegExp(`(${NUM})(?:\\s*[–—-]\\s*(${NUM}))?\\s*(мес[\\p{L}]*\\.?|дн[\\p{L}]*\\.?|лет|года?)(?![\\p{L}])`, 'gu');
const toNum = (s) => parseFloat(String(s).replace(/[   ]/g, '').replace(',', '.'));

function entityLeft(text, idx) {
  let left = text.slice(0, idx);
  const cut = Math.max(left.lastIndexOf('. '), left.lastIndexOf('; '), left.lastIndexOf('<br>'), left.lastIndexOf('! '));
  if (cut >= 0) left = left.slice(cut + 2);
  const toks = left.replace(/<br>/g, ' ').split(/\s+/).filter(Boolean).slice(-7);
  const clean2 = toks.map((w) => w.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}≥≤]/gu, ''));
  for (let i = clean2.length - 1; i >= 0; i--) {
    for (const [re, name] of ENT) {
      if (re.test(clean2[i])) {
        const between = clean2.slice(i + 1).join(' ');
        let q = '';
        if (/(^| )(от|мин\p{L}*|≥)( |$)|не менее/u.test(between)) q = 'min';
        else if (/(^| )(до|макс\p{L}*|≤)( |$)|не более/u.test(between)) q = 'max';
        else if (/умолч/.test(between)) q = 'def';
        return { name, q };
      }
    }
  }
  return null;
}

function scanNumbers(doc) {
  const out = []; // {key, val, disp, n}
  for (const { n, t } of doc.lines) {
    if (/^\|?\s*:?-{3,}/.test(t)) continue;
    const text = clean(t).replace(/`[^`]*`/g, ' ').replace(/\|/g, ' ¦ ');
    const push = (kind, m, valTxt, disp) => {
      const e = entityLeft(text, m.index);
      if (!e) return;
      if (kind === 'pct' && !PCT_ENT.has(e.name)) return;
      if (kind === 'money' && !MONEY_ENT.has(e.name)) return;
      if (kind === 'term' && e.name !== 'срок') return;
      const key = e.name + '|' + kind + (kind === 'money' ? '|' + e.q : kind === 'term' ? '|' + valTxt.replace(/[d-]+/g, '') : '');
      out.push({ key, ent: e.name, kind, val: valTxt, disp, n });
    };
    let m;
    RE_PCT.lastIndex = 0;
    while ((m = RE_PCT.exec(text))) {
      const a = toNum(m[1]), b = m[2] ? toNum(m[2]) : null;
      push('pct', m, b == null ? `${a}%` : `${a}-${b}%`, b == null ? `${a}%` : `${a}–${b}%`);
    }
    RE_MONEY.lastIndex = 0;
    while ((m = RE_MONEY.exec(text))) {
      const mult = /тыс/.test(m[3] || '') ? 1e3 : /млн/.test(m[3] || '') ? 1e6 : 1;
      const a = toNum(m[1]) * mult, b = m[2] ? toNum(m[2]) * mult : null;
      push('money', m, b == null ? `${a}` : `${a}-${b}`, `${m[0].trim()}`);
    }
    RE_TERM.lastIndex = 0;
    while ((m = RE_TERM.exec(text))) {
      const unit = /дн/.test(m[3]) ? 'дн' : /лет|год/.test(m[3]) ? 'лет' : 'мес';
      const a = toNum(m[1]), b = m[2] ? toNum(m[2]) : null;
      push('term', m, (b == null ? `${a}` : `${a}-${b}`) + unit, `${m[0].trim()}`);
    }
  }
  return out;
}

function groupBy(arr, f) {
  const g = new Map();
  for (const x of arr) { const k = f(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
  return g;
}
function valueStats(items) {
  const byVal = groupBy(items, (x) => x.val);
  const vals = [...byVal.entries()].map(([val, xs]) => ({ val, count: xs.length, n: xs[0].n, disp: xs[0].disp }));
  const primary = vals.slice().sort((a, b) => b.count - a.count || a.n - b.n)[0];
  return { vals, primary };
}
const showVals = (vals) => vals.slice(0, 4).map((v) => `${v.disp} (${v.n})`).join(', ');

function cmpNumbers(A, B, numsA, numsB) {
  const rows = [];
  const gA = groupBy(numsA, (x) => x.key), gB = groupBy(numsB, (x) => x.key);
  for (const [key, ia] of gA) {
    const ib = gB.get(key);
    if (!ib) continue;
    const sa = valueStats(ia), sb = valueStats(ib);
    const setA = new Set(sa.vals.map((v) => v.val)), setB = new Set(sb.vals.map((v) => v.val));
    const [ent, kind] = key.split('|');
    let diff;
    if (kind === 'money') diff = ![...setA].some((v) => setB.has(v));
    else diff = sa.primary.val !== sb.primary.val && !(setB.has(sa.primary.val) && setA.has(sb.primary.val));
    if (!diff) continue;
    const q = key.split('|')[2];
    const what = ent + (kind === 'money' && q ? ` (${{ min: 'от', max: 'до', def: 'по умолчанию' }[q]})` : '');
    rows.push({
      type: 'Число', what, a: showVals(sa.vals), b: showVals(sb.vals),
      aLine: sa.primary.n, bLine: sb.primary.n, A, B, sev: 1, inline: true,
    });
  }
  return rows;
}

// ---------- 2-3. релизы и задачи ----------
const RE_REF = /(?<![\p{L}\p{N}])(?:(PRODUCT|MASHINA|MASH|DESIGN|QA)-(\d+)|(?:эпик[\p{L}]*|PRD|ПРД)\s+(?:№\s*)?(\d{3,4})(?!\d)|(?<![\d.,-])(\d{3,4})(?=\s*[—–-]\s*релиз))/giu;
const RE_DATE = /(\d{2}\.\d{2}(?:\.\d{4})?)(?!\d)/g;
const refKey = (m) => (m[1] && !/^PRODUCT$/i.test(m[1]) ? `${m[1].toUpperCase()}-${m[2]}` : `PRODUCT-${m[2] || m[3] || m[4]}`);
const dateEq = (x, y) => {
  const [dx, mx, yx] = x.split('.'), [dy, my, yy] = y.split('.');
  return dx === dy && mx === my && (!yx || !yy || yx === yy);
};

function scanRelease(doc) {
  const out = [];
  if (doc.epic && doc.headerRelease) out.push({ epic: doc.epic, date: doc.headerRelease, n: doc.headerReleaseLine, src: 'шапка' });
  for (const { n, t } of doc.lines) {
    const text = clean(t);
    const refs = [];
    let m;
    RE_REF.lastIndex = 0;
    while ((m = RE_REF.exec(text))) refs.push({ key: refKey(m), idx: m.index, end: m.index + m[0].length });
    if (!refs.length) continue;
    RE_DATE.lastIndex = 0;
    while ((m = RE_DATE.exec(text))) {
      const di = m.index, de = di + m[0].length;
      const pre = text.slice(Math.max(0, di - 18), di);
      const kw = /(релиз[\p{L}]*|выход[\p{L}]*|выпуск[\p{L}]*|выйд[\p{L}]*|(?<![\p{L}])[сС])\s+(?:на\s+|в\s+)?$/u.test(pre) || /\($/.test(pre) && /^\)/.test(text.slice(de));
      if (!kw) continue;
      // ближайший ref в пределах 45 знаков, в одном предложении
      let best = null, bd = 1e9;
      for (const r of refs) {
        const d = r.end <= di ? di - r.end : r.idx - de;
        if (d < 0 || d > 45) continue;
        const seg = r.end <= di ? text.slice(r.end, di) : text.slice(de, r.idx);
        if (/[.!?;]\s+[А-ЯA-Z]|¦|<br>/.test(seg)) continue;
        if (d < bd) { bd = d; best = r; }
      }
      if (best) out.push({ epic: best.key, date: m[1], n, src: 'текст' });
    }
  }
  return out;
}

function cmpRelease(A, B, ra, rb) {
  const rows = [];
  const gA = groupBy(ra, (x) => x.epic), gB = groupBy(rb, (x) => x.epic);
  for (const [epic, ia] of gA) {
    const ib = gB.get(epic);
    if (!ib) continue;
    if (ia.some((x) => ib.some((y) => dateEq(x.date, y.date)))) continue;
    const fa = ia.find((x) => x.src === 'шапка') || ia[0], fb = ib.find((x) => x.src === 'шапка') || ib[0];
    rows.push({
      type: 'Релиз', what: `${epic}: дата релиза`,
      a: `${fa.date}${fa.src === 'шапка' ? ', шапка' : ''}`, b: `${fb.date}${fb.src === 'шапка' ? ', шапка' : ''}`,
      aLine: fa.n, bLine: fb.n, A, B, sev: 0,
    });
  }
  return rows;
}

// названия задач: «Название» (PRODUCT-N) / PRODUCT-N «Название» / H1 файла
function scanTitles(doc) {
  const out = [];
  if (doc.epic && doc.title) out.push({ epic: doc.epic, title: doc.title, n: 1 });
  for (const { n, t } of doc.lines) {
    const text = clean(t);
    let m;
    const re1 = /«([^«»]{3,80})»\s*\(\s*(?:Confluence\s+)?(?:PRD\s+|эпик\s+)?(?:(PRODUCT|MASH|MASHINA)-(\d+)|(\d{3,4}))/g;
    while ((m = re1.exec(text))) out.push({ epic: m[2] ? (m[2] === 'PRODUCT' ? 'PRODUCT-' + m[3] : `${m[2]}-${m[3]}`) : 'PRODUCT-' + m[4], title: m[1], n });
  }
  return out;
}
const simplifyTitle = (s) => norm(s).replace(/^(prd|лк|ооо)\s+/g, '').replace(/^(prd|лк|ооо)\s+/g, '');
function cmpTitles(A, B, ta, tb) {
  const rows = [];
  const gA = groupBy(ta, (x) => x.epic), gB = groupBy(tb, (x) => x.epic);
  for (const [epic, ia] of gA) {
    const ib = gB.get(epic);
    if (!ib) continue;
    const sa = new Set(ia.map((x) => simplifyTitle(x.title))), sb = new Set(ib.map((x) => simplifyTitle(x.title)));
    if ([...sa].some((x) => sb.has(x))) continue;
    const bestNear = [...sa].some((x) => [...sb].some((y) => nearName(x, y)));
    if (bestNear) continue; // почти совпадают - это ловит проверка названий
    rows.push({ type: 'Задача', what: `${epic}: название`, a: `«${ia[0].title}»`, b: `«${ib[0].title}»`, aLine: ia[0].n, bLine: ib[0].n, A, B, sev: 0 });
  }
  return rows;
}

// ---------- 4. названия ----------
const RE_COMPANY = /(?<![\p{L}\p{N}])(?:[A-ZА-ЯЁ][\p{L}]+\s+)(?:Лизинг[\p{L}]*|Leasing|Банк[\p{L}]*|Bank|Финанс[\p{L}]*|Капитал|Страхов[\p{L}]*)(?:\s+(?:Плюс|Plus|Групп[\p{L}]*|Group))?/gu;
function scanNames(doc) {
  const out = new Map(); // norm -> {disp,n,kind}
  const add = (disp, n, kind) => {
    const nn = norm(disp).replace(/^((лк|ооо|осоо|оао|prd|прд)\s+)+/, '');
    const w = nn.split(' ');
    if (nn.length < 3 || w.length > 6 || /^\d/.test(nn) || /[.!?:]$/.test(disp.trim())) return;
    if (!out.has(nn)) out.set(nn, { disp: disp.trim(), n, kind });
  };
  for (const { n, t } of doc.lines) {
    const text = clean(t).replace(/`[^`]*`/g, ' ');
    let m;
    const reQ = /«([^«»]{2,80})»/g;
    while ((m = reQ.exec(text))) add(m[1].replace(/[,.]+$/, ''), n, 'q');
    RE_COMPANY.lastIndex = 0;
    while ((m = RE_COMPANY.exec(text))) add(m[0], n, 'co');
  }
  return out;
}
const isCo = (d) => { RE_COMPANY.lastIndex = 0; return RE_COMPANY.test(d.replace(/^(ЛК|ООО|ОсОО)\s+/, "")); };
function nearName(a, b) {
  if (a === b) return false;
  const wa = a.split(' '), wb = b.split(' ');
  if (wa.some((w) => NEG.has(w)) !== wb.some((w) => NEG.has(w))) return false;
  const ca = wa.filter((w) => !PREP.has(w)), cb = wb.filter((w) => !PREP.has(w));
  if (!ca.length || !cb.length) return false;
  if (ca.join(' ') === cb.join(' ') && ca.length >= 2) return true;
  const [s, l] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  if (s.length >= 2 && l.length - s.length === 1 && l.slice(0, s.length).join(' ') === s.join(' ')) return true;
  if (ca.length === cb.length) {
    const d = ca.map((w, i) => i).filter((i) => ca[i] !== cb[i]);
    if (d.length === 1) {
      const x = ca[d[0]], y = cb[d[0]];
      if (/^[a-z]+$/.test(x) && /^[a-z]+$/.test(y) && Math.min(x.length, y.length) >= 6 && lev(x, y) <= 2) return true; // опечатки только в латинице: в русском это падежи
    }
  }
  return false;
}
function cmpNames(A, B, na, nb) {
  const rows = [];
  for (const [a, ia] of na) {
    for (const [b, ib] of nb) {
      if (!nearName(a, b)) continue;
      if (nb.has(a) && na.has(b)) continue; // обе формы есть в обоих файлах
      rows.push({
        type: isCo(ia.disp) || isCo(ib.disp) ? 'Компания' : 'Название',
        what: 'почти совпадают', a: `«${ia.disp}»`, b: `«${ib.disp}»`, aLine: ia.n, bLine: ib.n, A, B, sev: 2,
      });
    }
  }
  return rows;
}

// ---------- 5. события и параметры ----------
const RE_ID = /[a-z][a-z0-9]*(?:_[a-z0-9]+)*/g;
const GROUPS = {
  listing: ['listing', 'ad', 'advert', 'advertisement', 'announcement', 'item', 'offer'],
  lead: ['lead', 'apply', 'application', 'request', 'order', 'claim'],
  submit: ['submit', 'submitted', 'send', 'sent', 'create', 'created', 'post', 'posted'],
  click: ['click', 'clicked', 'tap', 'tapped', 'press', 'pressed'],
  show: ['show', 'shown', 'view', 'viewed', 'display', 'displayed', 'impression'],
  company: ['company', 'partner', 'lender'],
  pct: ['pct', 'percent', 'percentage'],
};
const CANON = {};
for (const [c, ws] of Object.entries(GROUPS)) for (const w of ws) CANON[w] = c;
const canonPart = (w) => CANON[w] || CANON[w.replace(/(ed|ing|s)$/, '')] || w.replace(/(ed|ing|s)$/, (x) => (w.length > 5 ? '' : x));
const canonName = (s) => s.split('_').map(canonPart).join('_');
function splitCells(line) {
  const s = line.replace(/\\\|/g, '¦').trim().replace(/^\||\|$/g, '');
  return s.split('|').map((c) => c.trim());
}
function scanAnalytics(doc) {
  const events = new Map(); // name -> {n, params:Set}
  const params = new Map(); // name -> n
  let header = null;
  for (const { n, t } of doc.lines) {
    if (!/^\s*\|/.test(t)) { header = null; }
    else {
      const cells = splitCells(t);
      if (/^:?-{3,}/.test(cells[0])) continue;
      if (!header) { header = cells.map((c) => c.toLowerCase()); continue; }
      const h0 = header[0] || '';
      const idsOf = (c, strict) => {
        const src = c.replace(/<br>/g, ' ').replace(/\([^)]*\)/g, ' ');
        const bt = [...src.matchAll(/`([^`]+)`/g)].map((x) => x[1].trim()).filter((x) => /^[a-z][a-z0-9_]*$/.test(x));
        if (bt.length || strict) return bt;
        return (src.match(RE_ID) || []);
      };
      if (/событ/.test(h0)) {
        const names = idsOf(cells[0], true).filter((x) => x.includes('_'));
        const pi = header.findIndex((h) => /параметр/.test(h));
        const ps = pi > 0 ? idsOf(cells[pi] || '', false).filter((x) => /^[a-z][a-z0-9_]*$/.test(x)) : [];
        for (const e of names) {
          if (!events.has(e)) events.set(e, { n, params: new Set() });
          ps.forEach((p) => { events.get(e).params.add(p); if (!params.has(p)) params.set(p, n); });
        }
      } else if (/параметр/.test(h0)) {
        for (const p of idsOf(cells[0], true)) if (!params.has(p)) params.set(p, n);
      }
    }
  }
  // «name = value» вне таблиц - параметр
  for (const { n, t } of doc.lines) {
    if (/^\s*\|/.test(t)) continue;
    for (const m of t.matchAll(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\s*(?:=|in\b)/g)) if (!params.has(m[1])) params.set(m[1], n);
  }
  return { events, params };
}
function cmpIds(A, B, ma, mb, label) {
  const rows = [];
  for (const [a, ia] of ma) {
    for (const [b, ib] of mb) {
      if (a === b || ma.has(b) || mb.has(a)) continue;
      const same = canonName(a) === canonName(b) || (Math.min(a.length, b.length) >= 8 && lev(a, b) <= 2);
      if (!same) continue;
      rows.push({ type: label, what: 'одно и то же под разными именами', a: '`' + a + '`', b: '`' + b + '`', aLine: ia.n ?? ia, bLine: ib.n ?? ib, A, B, sev: 3 });
    }
  }
  return rows;
}
function cmpEventParams(A, B, ea, eb) {
  const rows = [];
  for (const [e, ia] of ea) {
    const ib = eb.get(e);
    if (!ib || !ia.params.size || !ib.params.size) continue;
    const onlyA = [...ia.params].filter((p) => !ib.params.has(p)), onlyB = [...ib.params].filter((p) => !ia.params.has(p));
    if (!onlyA.length && !onlyB.length) continue;
    rows.push({
      type: 'Событие', what: `\`${e}\`: разные параметры`,
      a: onlyA.length ? 'только: ' + onlyA.map((x) => '`' + x + '`').join(', ') : 'нет лишних', b: onlyB.length ? 'только: ' + onlyB.map((x) => '`' + x + '`').join(', ') : 'нет лишних',
      aLine: ia.n, bLine: ib.n, A, B, sev: 3,
    });
  }
  return rows;
}

// ---------- сборка ----------
function xcheck(paths) {
  const docs = paths.map(load);
  const info = docs.map((d) => ({
    d, nums: scanNumbers(d), rel: scanRelease(d), titles: scanTitles(d), names: scanNames(d), an: scanAnalytics(d),
  }));
  const rows = [];
  for (let i = 0; i < info.length; i++) {
    for (let j = i + 1; j < info.length; j++) {
      const a = info[i], b = info[j];
      rows.push(
        ...cmpNumbers(a.d, b.d, a.nums, b.nums),
        ...cmpRelease(a.d, b.d, a.rel, b.rel),
        ...cmpTitles(a.d, b.d, a.titles, b.titles),
        ...cmpNames(a.d, b.d, a.names, b.names),
        ...cmpIds(a.d, b.d, a.an.events, b.an.events, 'Событие'),
        ...cmpIds(a.d, b.d, a.an.params, b.an.params, 'Параметр'),
        ...cmpEventParams(a.d, b.d, a.an.events, b.an.events),
      );
    }
  }
  // убрать повторы
  const seen = new Set();
  const uniq = rows.filter((r) => { const k = [r.type, r.what, r.a, r.b, r.A.label, r.B.label].join('§'); if (seen.has(k)) return false; seen.add(k); return true; });
  uniq.sort((x, y) => x.sev - y.sev);
  const items = uniq.map((r, k) => ({
    n: k + 1, type: r.type, what: r.what,
    a: { file: r.A.label, path: r.A.path, value: r.a, line: r.aLine, inline: !!r.inline },
    b: { file: r.B.label, path: r.B.path, value: r.b, line: r.bLine, inline: !!r.inline },
  }));
  return { count: items.length, items, files: docs.map((d) => ({ label: d.label, path: d.path })) };
}

function toMarkdown(res) {
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  const out = ['| # | Тип | Что | Файл A: значение (строка) | Файл B: значение (строка) |', '|---|---|---|---|---|'];
  for (const r of res.items) {
    out.push(`| ${r.n} | ${r.type} | ${esc(r.what)} | ${esc(r.a.file)}: ${esc(r.a.value)}${r.a.inline ? '' : ` (стр. ${r.a.line})`} | ${esc(r.b.file)}: ${esc(r.b.value)}${r.b.inline ? '' : ` (стр. ${r.b.line})`} |`);
  }
  out.push('', `расхождений: ${res.count}`);
  return out.join('\n');
}

module.exports = { xcheck, toMarkdown, nearName, norm };

if (require.main === module) {
  const args = process.argv.slice(2);
  let jsonOut = null;
  const files = [];
  for (let i = 0; i < args.length; i++) { if (args[i] === '--json') jsonOut = args[++i]; else files.push(args[i]); }
  if (files.length < 2) { console.error('Использование: node prd_xcheck.js a.md b.md [c.md ...] [--json out.json]'); process.exit(2); }
  const res = xcheck(files);
  console.log(toMarkdown(res));
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(res, null, 2), 'utf8');
  process.exit(res.count > 0 ? 1 : 0);
}
