// Автопроверка готовой презентации weekly-report: правила review-checklist.md, которые проверяются без модели.
//   node check_deck.mjs <deck.pptx | deck.html> [--fin fin.json] [--jira-json epics.json | --no-jira]
// Запуск из корня проекта Mashina.kg: HTML рисует playwright из его node_modules, Jira читает jira_cli.
// Проверки (решение PO Р5, 30.11.2026):
//   текст - запрещённые слова, одна дата «данные на», заметки (pptx);
//   вёрстка - наложение текста на текст, подписи графика вплотную, текст под фигурой, обрезка (deck_layout.mjs);
//   данные - итог = сумма частей (sums.json), итог = финотчёт (--fin), названия и релизы фич = Jira (deck_data.mjs);
//   стадия фичи на слайде видна только цветом - её сверяет агент.
// Смысл цифр, выводы и заголовки остаются за агентом и Codex (codex-review.md).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { htmlLayout, pptxLayout } from "./deck_layout.mjs";
import { checkSums, checkFin, checkJira, loadEpics, readTree } from "./deck_data.mjs";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const flag = (k) => { const i = argv.indexOf(k); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const finPath = opt("--fin");
const jiraJson = opt("--jira-json");
const noJira = flag("--no-jira");
const deck = argv[0];
if (!deck || !fs.existsSync(deck)) { console.error("node check_deck.mjs <deck.pptx | deck.html> [--fin fin.json] [--jira-json epics.json | --no-jira]"); process.exit(2); }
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
];

const rows = [];
let fails = 0;
let warns = 0;
const add = (where, what, bad, detail = "", warn = false) => {
  rows.push([where, what, bad ? (warn ? "ПРОВЕРИТЬ" : "FAIL") : "ok", detail]);
  if (bad) warn ? warns++ : fails++;
};

const count = slides.length;
add("все", "число слайдов 14–30", !(count >= 14 && count <= 30), String(count));
for (const r of RULES) {
  const hit = slides.filter((s) => r.re.test(s.t)).map((s) => s.n);
  add("слайды", r.why, hit.length > 0, hit.length ? `слайды ${hit.join(", ")}` : "", r.warn);
}
const dates = new Set(slides.flatMap((s) => [...s.t.matchAll(/[Дд]анные на (\d{2}\.\d{2})/g)].map((m) => m[1])));
add("все", "одна дата «данные на»", dates.size > 1, [...dates].join(", "));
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

const sums = checkSums(slides, readTree());
add("данные", "итог = сумма частей (sums.json)", sums.length > 0, sums.join(" || "));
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
}

for (const r of rows) console.log(r.join(" · "));
console.log(`\nОшибок: ${fails}. Проверить вручную: ${warns}. Смысловые пункты review-checklist.md проверяет агент.`);
process.exit(fails ? 1 : 0);
