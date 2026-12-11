// Автопроверка готовой презентации weekly-report: правила review-checklist.md, которые проверяются без модели.
//   node check_deck.mjs <deck.pptx | deck.html> [--fin fin.json] [--jira-json epics.json [--versions-json versions.json] | --no-jira]
// Запуск из корня проекта Mashina.kg: HTML рисует playwright из его node_modules, Jira читает jira_cli.
// Проверки (решение PO Р5, 30.11.2026):
//   текст - запрещённые слова, одна дата «данные на», заметки (pptx);
//   даты - одна метка «WBR дд.мм–дд.мм», срез данных не старше конца недели, закрытый месяц не прогноз (ревью 08.12);
//   вёрстка - наложение текста на текст, подписи графика вплотную, текст под фигурой, обрезка (deck_layout.mjs);
//   данные - итог = сумма частей (sums.json), итог = финотчёт (--fin), названия и релизы фич = Jira (deck_data.mjs);
//   даты релизов = неархивные версии Mashina.kg в MASH и PRODUCT (разбор 09.12);
//   чистый вид (PO 09.12) - «Решение CEO», сноски, оговорки, snake_case, текст < 18 px, заголовок 3+ строки.
//   плитка = последняя точка графика (data-tile / data-last, data-value; PO 09.12);
//   стадия фичи на слайде видна только цветом - её сверяет агент.
// Смысл цифр, выводы и заголовки остаются за агентом и Codex (codex-review.md).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { htmlLayout, pptxLayout } from "./deck_layout.mjs";
import { checkSums, checkFin, checkJira, loadEpics, readTree, checkReleaseDates, loadVersions } from "./deck_data.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const flag = (k) => { const i = argv.indexOf(k); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const finPath = opt("--fin");
const jiraJson = opt("--jira-json");
const versionsJson = opt("--versions-json");
const noJira = flag("--no-jira");
const deck = argv[0];
if (!deck || !fs.existsSync(deck)) { console.error("node check_deck.mjs <deck.pptx | deck.html> [--fin fin.json] [--jira-json epics.json [--versions-json versions.json] | --no-jira]"); process.exit(2); }
const isHtml = /\.html?$/i.test(deck);

const num = (f) => Number(f.match(/(\d+)/)[1]);
const xmlText = (xml) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" ");
let slides = [];
let notes = null;

if (isHtml) {
  const r = await htmlLayout(deck);
  if (r.error) { console.error(r.error); process.exit(2); }
  slides = r.slides.map((s, i) => ({ ...s, t: r.texts[i] }));
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "deck-"));
  execFileSync(process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar", ["-xf", path.resolve(deck), "-C", tmp]);
  const slideDir = path.join(tmp, "ppt", "slides");
  const notesDir = path.join(tmp, "ppt", "notesSlides");
  slides = fs.readdirSync(slideDir).filter((f) => /^slide\d+\.xml$/.test(f)).sort((a, b) => num(a) - num(b)).map((f) => {
    const xml = fs.readFileSync(path.join(slideDir, f), "utf8");
    // Блоки для сверки данных: ячейки таблиц (строка = a:tr) и фигуры с текстом.
    const blocks = [];
    let row = 0;
    for (const tr of xml.matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)) {
      row++;
      [...tr[0].matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].forEach((tc, j) => { const t = xmlText(tc[0]).trim(); if (t) blocks.push({ t, x: j, y: row * 100 }); });
    }
    return { n: num(f), t: xmlText(xml), issues: pptxLayout(xml), blocks };
  });
  notes = fs.existsSync(notesDir)
    ? Object.fromEntries(fs.readdirSync(notesDir).filter((f) => /^notesSlide\d+\.xml$/.test(f)).map((f) => [num(f), xmlText(fs.readFileSync(path.join(notesDir, f), "utf8"))]))
    : {};
  fs.rmSync(tmp, { recursive: true, force: true });
}

const RULES = [
  { re: /\bWAU\b/i, why: "WAU не показывать (решение 14.09)" },
  { re: /доля платящих/i, why: "«Доля платящих» из raw.events не показывать (MPAU / MAU — проверить источник)", warn: true },
  { re: /нет данных|уточнить|\bTBD\b/i, why: "Нет «нет данных», «уточнить», TBD" },
  { re: /\b(MASH|PRODUCT|DESIGN|QA)-\d+\b/, why: "Ключи Jira в названиях задач — только в заметках", warn: true },
  { re: /^\s*Источник\s*:/im, why: "Нет строки «Источник» на слайде" },
  // Разбор WBR 30.11–06.12 (09.12.2026): правки PO, которые повторялись.
  { re: /[Рр]ешени[еяю]\s+CEO/, why: "«Решение PO», не «Решение CEO» (PO 08.12 и 09.12)" },
  { re: /\*|[¹²³⁴⁵]/, why: "Сносок «*» на слайде нет — оговорки в заметки докладчика (чистый вид, PO 09.12)" },
  { re: /\((?:оценка|экспертная оценка|в модели|не посчитан[а-я]*)\)|нужен ответ|нужен отч[её]т|проверить форму/i, why: "Оговорки и рабочие пометки — в заметки докладчика (чистый вид, PO 09.12)" },
  { re: /\b[a-z]+_[a-z][a-z_]*\b/, why: "Технические ключи из данных (snake_case) на слайде — на языке CEO (PO 09.12: «покупки аккаунт авто»)" },
  { re: /\b\d{1,2}(?:\.\d{2})?-\d{1,2}\.\d{2}\b/, why: "Диапазон дат — через «–», не дефис: «25–31.10»" },
  { re: /п\.\s?п\./, why: "Доли и конверсии — относительный %, не п.п. (PO 09.12); п.п. — только по решению PO", warn: true },
  { re: /(?<![\p{L}\d])(?:P\d{2}|A\/A|DS v\.?5|пул[а-яё]*|релизит[а-яё]*|лейбл[а-яё]*)(?![\p{L}\d])/iu, why: "Жаргон — простыми словами (PO 09.12: «каждое слово понятно»)", warn: true },
  { re: /\d%/, why: "Процент с пробелом «10 %»; без пробела — только в названии фичи из Jira", warn: true },
  { re: /\d\s[+−×-]\s\d[\d\s]*=\s?[−-]?\d/, why: "Арифметика расчёта на слайде — в заметки докладчика", warn: true },
];

const rows = [];
let fails = 0;
let warns = 0;
const add = (where, what, bad, detail = "", warn = false) => {
  rows.push([where, what, bad ? (warn ? "ПРОВЕРИТЬ" : "FAIL") : "ok", detail]);
  if (bad) warn ? warns++ : fails++;
};

const count = slides.length;
// 14–50: HTML-колода с 01.12 — 40–44 слайда; порог 30 давал постоянную ошибку, её принимали как «известную» (разбор 09.12).
add("все", "число слайдов 14–50", !(count >= 14 && count <= 50), String(count));
for (const r of RULES) {
  const hit = slides.filter((s) => r.re.test(s.t)).map((s) => s.n);
  add("слайды", r.why, hit.length > 0, hit.length ? `слайды ${hit.join(", ")}` : "", r.warn);
}
const dates = new Set(slides.flatMap((s) => [...s.t.matchAll(/[Дд]анные на (\d{2}\.\d{2})/g)].map((m) => m[1])));
add("все", "одна дата «данные на»", dates.size > 1, [...dates].join(", "));

// Даты внутри слайдов (ревью 08.12.2026: старые слайды прошлой недели прошли как «ok»).
// Неделя отчёта = самая поздняя метка «WBR дд.мм–дд.мм» в колоде; всё, что старше её конца, — устарело.
const dayOf = (d, m, ref) => { // дд.мм → номер дня; год угадываем по близости к ref (декабрь ↔ январь)
  let y = 2000;
  if (ref && m - ref.m > 6) y--; else if (ref && ref.m - m > 6) y++;
  return Date.UTC(y, m - 1, d) / 864e5;
};
const labels = new Map(); // "дд.мм" конца недели → слайды
for (const s of slides) for (const m of s.t.matchAll(/WBR\s+\d{1,2}(?:\.\d{2})?\s*[–—-]\s*(\d{1,2})\.(\d{2})/g)) {
  const k = `${m[1].padStart(2, "0")}.${m[2]}`;
  if (!labels.has(k)) labels.set(k, new Set());
  labels.get(k).add(s.n);
}
const ends = [...labels.keys()].map((k) => ({ k, d: +k.slice(0, 2), m: +k.slice(3) }));
const endRef = ends.length ? ends.reduce((a, b) => (dayOf(b.d, b.m, a) > dayOf(a.d, a.m, a) ? b : a)) : null;
const list = (set) => [...set].sort((a, b) => a - b).join(", ");
if (endRef) {
  const stale = ends.filter((e) => e.k !== endRef.k);
  add("даты", `метка недели одна (WBR …${endRef.k})`, stale.length > 0, stale.map((e) => `…${e.k}: слайды ${list(labels.get(e.k))}`).join(" || "));
  const endDay = dayOf(endRef.d, endRef.m, endRef);
  // Срез данных старше конца недели: финотчёт, срез, «данные на», «факт на» — FAIL; просто «на дд.мм» — ПРОВЕРИТЬ.
  const hard = [], soft = [];
  for (const s of slides) {
    if (s.n === 1) continue;
    for (const m of s.t.matchAll(/(финотч[её]т[а-яё]*|срез[а-яё]*|данные на|факт на|на)\s+(\d{2})\.(\d{2})(?!\.\d)/gi)) {
      if (dayOf(+m[2], +m[3], endRef) >= endDay) continue;
      (/^на$/i.test(m[1]) ? soft : hard).push(`слайд ${s.n}: «${m[0]}»`);
    }
  }
  add("даты", `срез данных не старше конца недели ${endRef.k}`, hard.length > 0, [...new Set(hard)].join("; "));
  if (soft.length) add("даты", "«на дд.мм» раньше конца недели — срез или справка?", true, [...new Set(soft)].join("; "), true);
  // Закрытый месяц показан прогнозом: «прогноз ноября», когда неделя кончилась в декабре.
  const MONTHS = ["январ", "феврал", "март", "апрел", "ма[йя]", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];
  const closed = [];
  for (const s of slides) for (const m of s.t.matchAll(new RegExp(`прогноз[а-яё]*\\s+(${MONTHS.join("|")})[а-яё]*`, "gi"))) {
    const mi = MONTHS.findIndex((x) => new RegExp(`^${x}`, "i").test(m[1])) + 1;
    if (dayOf(1, mi, endRef) < dayOf(1, endRef.m, endRef)) closed.push(`слайд ${s.n}: «${m[0]}»`);
  }
  add("даты", "закрытый месяц — факт, не прогноз", closed.length > 0, [...new Set(closed)].join("; "));
  // Месяц отчёта = месяц конца недели. Заголовок только про другой месяц — устарел после копии сборщика
  // (разбор 09.12: три круга «пиши про декабрь»). Итоги закрытого месяца («Ноябрь по направлениям») — законны, поэтому «проверить».
  const repMonth = MONTHS[endRef.m - 1];
  const other = [];
  for (const s of slides) {
    if (s.n === 1 || !s.title) continue;
    const ms = [...s.title.t.matchAll(new RegExp(`(${MONTHS.join("|")})[а-яё]*`, "gi"))].map((m) => m[0]);
    if (ms.length && !ms.some((m) => new RegExp(`^${repMonth}`, "i").test(m))) other.push(`слайд ${s.n}: «${s.title.t.slice(0, 50)}»`);
  }
  if (other.length) add("даты", `заголовок не про месяц отчёта (${repMonth.replace(/\[.*$/, "")}…) — итоги закрытого месяца или устарел?`, true, other.join("; "), true);
} else add("даты", "метка недели «WBR дд.мм–дд.мм»", true, "метка не найдена — даты внутри слайдов не сверены", true);
if (notes) {
  const noNotes = slides.filter((s) => s.n > 1 && !(notes[s.n] || "").trim()).map((s) => s.n);
  add("заметки", "у слайдов есть заметки", noNotes.length > 0, noNotes.length ? `без заметок: ${noNotes.join(", ")}` : "");
}

// Вёрстка: наложение, слиплись, закрыт - FAIL; обрезка - ПРОВЕРИТЬ (список «и ещё N» прячет хвост намеренно).
const lay = slides.filter((s) => s.issues.some((x) => x.kind !== "обрезка"));
// pptx: пересекаются рамки фигур, а не сам текст - только ПРОВЕРИТЬ (PNG смотрит субагент, шаг 6 SKILL.md).
add("вёрстка", isHtml ? "текст не накладывается и не закрыт" : "рамки текста не пересекаются", lay.length > 0, lay.map((s) => `слайд ${s.n}: ${s.issues.filter((x) => x.kind !== "обрезка").map((x) => `${x.kind} ${x.text}`).join("; ")}`).join(" || "), !isHtml);
const clip = slides.filter((s) => s.issues.some((x) => x.kind === "обрезка"));
add("вёрстка", "текст не обрезан", clip.length > 0, clip.map((s) => `слайд ${s.n}: ${s.issues.filter((x) => x.kind === "обрезка").map((x) => x.text).join("; ")}`).join(" || "), true);
if (isHtml) {
  // Чистый вид (PO 09.12): мелкий текст = сноска или оговорка.
  const sm = slides.filter((s) => s.small && s.small.length);
  add("вёрстка", "текст ≥ 18 px, подписи графика ≥ 16 px", sm.length > 0, sm.map((s) => `слайд ${s.n}: ${s.small.slice(0, 4).join("; ")}${s.small.length > 4 ? ` и ещё ${s.small.length - 4}` : ""}`).join(" || "));
  // Заголовок короткий (PO 08.12 «не захламляй», 09.12 «до одной строки»): 3+ строки — ошибка, 2 — проверить (длинное название фичи из Jira допустимо).
  const t3 = slides.filter((s) => s.n > 1 && s.title && s.title.lines > 2), t2 = slides.filter((s) => s.n > 1 && s.title && s.title.lines === 2);
  add("заголовки", "заголовок не длиннее 2 строк", t3.length > 0, t3.map((s) => `слайд ${s.n}: «${s.title.t.slice(0, 60)}»`).join("; "));
  if (t2.length) add("заголовки", "заголовок в 2 строки — сократить, если это не название фичи из Jira", true, t2.map((s) => `слайд ${s.n}`).join(", "), true);
}

const sums = checkSums(slides, readTree());
add("данные", "итог = сумма частей (sums.json)", sums.length > 0, sums.join(" || "));
// Плитка = последняя точка графика (правило PO, разбор 09.12): data-tile / data-last с data-value, id общий на слайд.
if (isHtml) {
  const tileBad = [], tileWarn = [];
  let marked = 0;
  const parse = (v) => (v != null && v.trim() !== "" && Number.isFinite(Number(v.trim().replace(",", "."))) ? Number(v.trim().replace(",", ".")) : null);
  for (const s of slides) {
    const marks = s.marks || [];
    marked += marks.length;
    const byId = new Map();
    for (const m of marks) {
      const g = byId.get(m.id) || { tile: [], last: [] };
      g[m.kind].push(m);
      byId.set(m.id, g);
    }
    for (const [id, g] of byId) {
      if (g.tile.length > 1 || g.last.length > 1) tileWarn.push(`слайд ${s.n}: дубль id «${id}»`);
      if (!g.tile.length || !g.last.length) { tileWarn.push(`слайд ${s.n}: «${id}» — нет пары (${g.tile.length ? "нет data-last" : "нет data-tile"})`); continue; }
      const t = g.tile[0], l = g.last[0];
      const tv = parse(t.value), lv = parse(l.value);
      if (tv == null || lv == null) { tileWarn.push(`слайд ${s.n}: «${id}» — data-value не число («${t.value}» / «${l.value}»)`); continue; }
      if (tv !== lv) tileBad.push(`слайд ${s.n}: «${id}» плитка ${tv} ≠ последняя точка ${lv}`);
    }
  }
  if (!marked) add("данные", "разметки плиток нет — сверено глазом", true, "data-tile / data-last не найдены", true);
  else {
    add("данные", "плитка = последняя точка графика", tileBad.length > 0, tileBad.join(" || "));
    if (tileWarn.length) add("данные", "плитка и график: пара, число, дубль id", true, tileWarn.join(" || "), true);
  }
}

if (finPath) {
  const fin = checkFin(slides, JSON.parse(fs.readFileSync(finPath, "utf8")));
  const bad = fin.filter((x) => !x.warn), soft = fin.filter((x) => x.warn);
  add("данные", "итог = финотчёт", bad.length > 0, bad.map((x) => x.text).join(" || "));
  if (soft.length) add("данные", "строки финотчёта в колоде", true, soft.map((x) => x.text).join(" || "), true);
} else add("данные", "итог = финотчёт", true, "не сверено: дай --fin <json> со строками финотчёта", true);

if (noJira) add("Jira", "названия и стадии = Jira", true, "не сверено: --no-jira", true);
else {
  try {
    const res = checkJira(slides, loadEpics({ jiraJson }));
    const bad = res.filter((x) => !x.warn), soft = res.filter((x) => x.warn);
    const nm = bad.filter((x) => x.text.includes(" ≠ Jira ")), rel = bad.filter((x) => !x.text.includes(" ≠ Jira "));
    add("Jira", "названия фич = Jira", nm.length > 0, nm.map((x) => x.text).join(" || "));
    add("Jira", "релиз фичи на слайде = fixVersion", rel.length > 0, rel.map((x) => x.text).join(" || "));
    if (soft.length) add("Jira", "сверка Jira", true, soft.map((x) => x.text).join(" || "), true);
  } catch (e) {
    add("Jira", "названия и стадии = Jira", true, `не сверено: ${String(e.message).split("\n")[0]}`, true);
  }
  // Даты релизов = неархивные версии Mashina.kg (D2, разбор 09.12). С --jira-json без --versions-json - не сверено.
  if (jiraJson && !versionsJson) add("Jira", "даты релизов = версии Mashina.kg", true, "не сверено: дай --versions-json", true);
  else {
    try {
      // Дата отчёта - из имени колоды (…_2026-12-07.html), иначе сегодня: по ней год у дат без года.
      const fd = path.basename(deck).match(/(\d{4})-(\d{2})-(\d{2})/);
      const ref = fd ? new Date(Date.UTC(+fd[1], +fd[2] - 1, +fd[3])) : new Date();
      const { archived, missing } = checkReleaseDates(slides, loadVersions({ versionsJson }), ref);
      add("Jira", "дата релиза — не архивная версия Mashina.kg", archived.length > 0, archived.join("; "));
      if (missing.length) add("Jira", "даты релиза нет в Jira — модельная дата? Подписать как план или убрать", true, missing.join("; "), true);
    } catch (e) {
      add("Jira", "даты релизов = версии Mashina.kg", true, `не сверено: ${String(e.message).split("\n")[0]}`, true);
    }
  }
}

for (const r of rows) console.log(r.join(" · "));
console.log(`\nОшибок: ${fails}. Проверить вручную: ${warns}. Смысловые пункты review-checklist.md проверяет агент.`);
process.exit(fails ? 1 : 0);
