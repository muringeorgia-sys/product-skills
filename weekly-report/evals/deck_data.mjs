// Сверка данных колоды (решение PO Р5, 30.11.2026):
//   суммы - строка-итог = сумма строк-частей на том же слайде (иерархия в sums.json, пополняет PO);
//   финотчёт - значения из --fin <json> {"Выручка": 11194041, ...} стоят в строках с той же подписью;
//   Jira - названия фич как в Jira (без [пометок]); релиз фичи на слайде релиза = fixVersion.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const norm = (s) => String(s ?? "").replace(/ё/gi, "е").replace(/[«»"“”]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const NUM = /^[−-]?\d{1,3}(?:[\s  ]\d{3})*(?:,\d+)?$|^[−-]?\d+(?:,\d+)?$/;
const toNum = (s) => Number(s.replace(/[\s  ]/g, "").replace("−", "-").replace(",", "."));
const decimals = (s) => (s.split(",")[1] || "").length;

// Строки: блоки на одной высоте (±10 px), слева направо; подпись - первый нечисловой блок.
export function rowsOf(blocks) {
  const sorted = [...blocks].sort((a, b) => a.y - b.y);
  const rows = [];
  for (const b of sorted) {
    const r = rows.find((x) => Math.abs(x.y - b.y) <= 10);
    if (r) r.cells.push(b); else rows.push({ y: b.y, cells: [b] });
  }
  return rows.map((r) => {
    const cells = r.cells.sort((a, b) => a.x - b.x);
    const label = cells.find((c) => !NUM.test(c.t) && !/%$/.test(c.t));
    const nums = cells.filter((c) => NUM.test(c.t)).map((c) => ({ v: toNum(c.t), d: decimals(c.t), raw: c.t }));
    return { label: label ? label.t : "", nums };
  }).filter((r) => r.label && r.nums.length);
}

export function checkSums(slides, tree) {
  const out = [];
  for (const s of slides) {
    const rows = rowsOf(s.blocks || []);
    const find = (name) => rows.find((r) => norm(r.label) === norm(name));
    for (const [parent, kids] of Object.entries(tree)) {
      const P = find(parent);
      const K = kids.map(find).filter(Boolean);
      // Нужна строка-итог и все части, кроме, может быть, одной (части без значения в месяце не выводятся).
      if (!P || K.length < 2 || K.length < kids.length - 1) continue;
      const cols = Math.min(P.nums.length, ...K.map((k) => k.nums.length));
      for (let j = 0; j < cols; j++) {
        const sum = K.reduce((a, k) => a + k.nums[j].v, 0);
        const d = Math.max(P.nums[j].d, ...K.map((k) => k.nums[j].d));
        const tol = d ? 0.5 * 10 ** -d * (K.length + 1) : Math.max(1, Math.abs(P.nums[j].v) * 0.0005);
        if (Math.abs(P.nums[j].v - sum) > tol) {
          out.push(`слайд ${s.n}: «${parent}» ${P.nums[j].raw}, сумма частей ${sum.toLocaleString("ru-RU")} (колонка ${j + 1}; частей ${K.length} из ${kids.length})`);
        }
      }
    }
  }
  return out;
}

// Финотчёт: каждое значение fin.json должно стоять в строке с этой подписью хотя бы на одном слайде.
export function checkFin(slides, fin) {
  const out = [];
  for (const [label, val] of Object.entries(fin)) {
    if (label.startsWith("_")) continue;
    const seen = [];
    for (const s of slides) for (const r of rowsOf(s.blocks || [])) if (norm(r.label) === norm(label)) seen.push(...r.nums.map((n) => ({ n: s.n, ...n })));
    if (!seen.length) { out.push({ warn: true, text: `«${label}»: строки с такой подписью в колоде нет` }); continue; }
    const ok = seen.some((x) => (x.d ? Math.abs(x.v - val / 1e6) <= 0.051 || Math.abs(x.v - val / 1e3) <= 0.51 : Math.abs(x.v - val) <= 1));
    if (!ok) out.push({ warn: false, text: `«${label}»: финотчёт ${Number(val).toLocaleString("ru-RU")}, в колоде ${[...new Set(seen.map((x) => `${x.raw} (сл. ${x.n})`))].slice(0, 4).join(", ")}` });
  }
  return out;
}

// --- Jira ---
const short = (s) => {
  const t = String(s || "").replace(/^\s*(\[[^\]]+\]\s*)+/, "").replace(/\s*\((PRODUCT|MASH|DESIGN|QA)-\d+\)/g, "").replace(/\s*\|\s*/g, ": ").trim();
  return t.slice(0, 1).toUpperCase() + t.slice(1);
};
// Стадия эпика по статусу - как в генераторе WBR (prep_jira).
export const stageOf = (st) => (/Выпущено/.test(st) ? "выпущено" : /Отложено|Отклонено|Отменено/.test(st) ? "park"
  : /Разработка|Бэклог разработки|Готово к выпуску/.test(st) ? "разработка и тесты" : /тех оценке|Нужна доработка/.test(st) ? "тех. оценка"
  : /дизайн/i.test(st) ? "дизайн" : /QA/.test(st) ? "QA-анализ" : "требования");
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.filter((r) => r.length > 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}

// Эпики из Jira через jira_cli (только чтение) или из файла --jira-json: [{key, summary, status, fv[]}].
export function loadEpics({ jiraJson, project = process.cwd() }) {
  if (jiraJson) return JSON.parse(fs.readFileSync(jiraJson, "utf8")).map((e) => ({ key: e.key, summary: e.summary, status: e.status, fv: e.fv || [] }));
  const cli = path.join(project, "03_scripts", "stable", "jira_cli", "jira.mjs");
  if (!fs.existsSync(cli)) throw new Error("нет jira_cli: запусти из корня проекта или дай --jira-json");
  const out = path.join(project, "tmp", `check_deck_jira_${Date.now()}.csv`);
  execFileSync(process.execPath, [cli, "search", "project = PRODUCT AND issuetype = Epic AND updated >= -120d", "--fields", "key,summary,status,fixVersions", "--out", out], { stdio: "pipe", timeout: 120000 });
  const rows = parseCsv(fs.readFileSync(out, "utf8"));
  fs.rmSync(out, { force: true });
  return rows.map((r) => ({ key: r.key, summary: r.summary, status: r.status, fv: r.fixVersions ? r.fixVersions.split(";") : [] }));
}

const tokens = (s) => new Set(norm(s).match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 2) || []);
const jacc = (a, b) => { let k = 0; for (const x of a) if (b.has(x)) k++; return k / (a.size + b.size - k || 1); };
const relDate = (fv) => { const f = fv.find((x) => x.startsWith("Mashina")); const m = f && f.match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${+m[1]}.${m[2]}` : ""; };

// Для сравнения: префикс продукта («Mashina.kg - », «Mashina: ») и формат дат («09/12» = «09.12») - служебное (R15, формат дат WBR).
const canon = (s) => norm(s).replace(/^(?:mashina|house|bazar)(?:\.kg)?\s*[-–—:]\s*/, "").replace(/\s[-–—]\s/g, " — ").replace(/\b(\d{2})[\/.-](\d{2})\b/g, "$1.$2").trim();

export function checkJira(slides, epics) {
  const out = [];
  const names = epics.map((e) => ({ ...e, name: short(e.summary), tok: tokens(short(e.summary)) }));
  const exact = new Set(names.map((e) => norm(e.name)));
  const canonSet = new Set(names.map((e) => canon(e.name)));
  const seen = new Set();
  for (const s of slides) {
    // Названия сверяем на слайдах фич и релизов: на слайдах выручки подписи категорий похожи на названия эпиков.
    const head = (s.blocks || []).map((x) => x.t).find((t) => /^(Релиз \d|Ключевые фичи|Фичи по)/.test(t));
    for (const b of head ? s.blocks : []) {
      const t = b.t.split(/\s*→|\s+·\s+/)[0].replace(/^Пример:\s*/, "").trim();
      if (t.length < 8 || exact.has(norm(t)) || canonSet.has(canon(t)) || NUM.test(t) || t.includes(" + ")) continue;
      const tk = tokens(t);
      if (tk.size < 2) continue;
      let best = null, sc = 0;
      for (const e of names) { const j = jacc(tk, e.tok); if (j > sc) { sc = j; best = e; } }
      // Блок с полным названием и припиской («→ 09.12 · +37 тыс.», «Пример: …») - совпадение.
      if (best && canon(t).includes(canon(best.name))) continue;
      // Название до двоеточия («Разметка воронка автофинансирования» при «…: от калькулятора до выдачи») - ПРОВЕРИТЬ: R15 просит не обрезать.
      if (best && canon(best.name).startsWith(canon(t) + ":")) {
        if (!seen.has(t)) { seen.add(t); out.push({ warn: true, text: `слайд ${s.n}: «${t.slice(0, 60)}» - обрезано, в Jira ${best.key} «${best.name.slice(0, 80)}»` }); }
        continue;
      }
      if (best && sc >= 0.6 && !seen.has(t)) {
        seen.add(t);
        out.push({ warn: false, text: `слайд ${s.n}: «${t.slice(0, 60)}» ≠ Jira ${best.key} «${best.name.slice(0, 60)}»` });
      }
    }
    // Релиз: фича на слайде «Релиз <д> <месяц>…» - fixVersion Mashina в Jira с этой датой;
    // перенесённая («Фича→ 09.12 · …») - с датой после стрелки. Стадия видна только цветом - её проверяет агент.
    const title = (s.blocks || []).map((b) => b.t).find((t) => /^Релиз \d{1,2} [а-я]+[,:]/.test(t));
    if (!title) continue;
    const [, d, mon] = title.match(/^Релиз (\d{1,2}) ([а-я]+)/);
    const date = `${+d}.${String(MONTHS.indexOf(mon) + 1).padStart(2, "0")}`;
    const checked = new Set();
    // Списки «Перенесены в релиз 20.01.2027» на слайде релиза: фича ждёт дату ближайшего заголовка списка над ней в той же колонке.
    const movedHeads = (s.blocks || []).filter((b) => /^Перенесен[аоы]? в релиз \d{2}\.\d{2}/.test(b.t));
    // Своя колонка = самый правый заголовок не правее фичи; заголовки левых колонок не берём.
    const headOf = (b) => {
      const left = movedHeads.filter((h) => h !== b && h.y < b.y && b.x >= h.x - 20);
      if (!left.length) return null;
      const colX = Math.max(...left.map((h) => h.x));
      return left.filter((h) => Math.abs(h.x - colX) <= 40).sort((a, c) => c.y - a.y)[0];
    };
    for (const b of s.blocks || []) {
      const cb = canon(b.t);
      const e = names.find((x) => x.name.length >= 6 && (cb === canon(x.name) || cb.startsWith(canon(x.name) + "→") || cb.startsWith(canon(x.name) + " →")));
      if (!e || checked.has(e.key)) continue;
      checked.add(e.key);
      const moved = b.t.match(/→\s*(\d{2})\.(\d{2})/);
      const mh = headOf(b)?.t.match(/(\d{2})\.(\d{2})/) || null;
      const want = moved ? `${+moved[1]}.${moved[2]}` : mh ? `${+mh[1]}.${mh[2]}` : date;
      const have = relDate(e.fv);
      if (have !== want) out.push({ warn: false, text: `слайд ${s.n}: «${e.name.slice(0, 50)}» - на слайде ${moved || mh ? "перенос на " : "релиз "}${want}, в Jira ${e.key} ${have || "без релиза Mashina"}` });
    }
  }
  return out;
}

// Даты релизов (D2, разбор WBR 09.12.2026: релиз 30.12 взяли из архивной версии без задач).
// Версии Mashina.kg из MASH и PRODUCT через jira_cli (только чтение) или из --versions-json: [{name, archived, releaseDate}].
export function loadVersions({ versionsJson, project = process.cwd() }) {
  if (versionsJson) return JSON.parse(fs.readFileSync(versionsJson, "utf8"));
  const cli = path.join(project, "03_scripts", "stable", "jira_cli", "jira.mjs");
  if (!fs.existsSync(cli)) throw new Error("нет jira_cli: запусти из корня проекта или дай --versions-json");
  const all = [];
  for (const key of ["MASH", "PRODUCT"]) {
    const out = path.join(project, "tmp", `check_deck_versions_${key}_${process.pid}_${Date.now()}.json`);
    execFileSync(process.execPath, [cli, "rest", "GET", `/rest/api/3/project/${key}/versions`, "--out", out], { stdio: "pipe", timeout: 120000 });
    all.push(...JSON.parse(fs.readFileSync(out, "utf8")));
    fs.rmSync(out, { force: true });
  }
  return all;
}

const MON_RE = "январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр";
const monNum = (w) => MON_RE.split("|").findIndex((x) => new RegExp(`^${x}`, "i").test(w)) + 1;
// Дата версии: из названия («Mashina.kg 02/12/2026», «Релиз mashina.kg 14/10»), иначе releaseDate.
const verDate = (v) => {
  const r = (v.releaseDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const m = v.name.match(/(\d{2})\/(\d{2})(?:\/(\d{4}))?/);
  if (m) { const y = m[3] ? +m[3] : r ? +r[1] : null; return y ? { d: +m[1], m: +m[2], y } : null; }
  return r ? { d: +r[3], m: +r[2], y: +r[1] } : null;
};
// Дата без года («релиз 30.12») - ближайшая к дате отчёта (декабрь ↔ январь).
const yearNear = (d, m, ref) => [ref.getUTCFullYear() - 1, ref.getUTCFullYear(), ref.getUTCFullYear() + 1]
  .sort((a, b) => Math.abs(Date.UTC(a, m - 1, d) - ref) - Math.abs(Date.UTC(b, m - 1, d) - ref))[0];

// «Релиз 9 декабря», «релиз 25.11», «Перенесены в релиз 20.01.2027», столбец «Дата релиза» -
// неархивная версия Mashina.kg с этой датой. Только архивная - FAIL; нет в Jira (модельная дата) - ПРОВЕРИТЬ.
export function checkReleaseDates(slides, versions, ref = new Date()) {
  const vs = versions.filter((v) => /mashina/i.test(v.name)).map((v) => ({ ...v, dt: verDate(v) })).filter((v) => v.dt);
  const archived = [], missing = [];
  for (const s of slides) {
    const found = [];
    // Год явно: «20.01.2027» или «9 декабря 2027»; без года - ближайший к дате отчёта.
    for (const m of s.t.matchAll(new RegExp(`[Рр]елиз[а-яё]*\\s+(\\d{1,2})(?:\\.(\\d{2})(?:\\.(\\d{4}))?|\\s+(${MON_RE})[а-яё]*(?:\\s+(\\d{4})(?!\\d))?)`, "g"))) {
      const y = m[3] || m[5];
      found.push({ d: +m[1], m: m[2] ? +m[2] : monNum(m[4]), y: y ? +y : null, raw: m[0].replace(/^[Рр]елиз[а-яё]*?(?=релиз)/, "") });
    }
    // Столбец «Дата релиза»: только даты под заголовком в той же колонке (±40 px), соседние колонки не трогаем.
    for (const h of (s.blocks || []).filter((b) => /^Дата релиза$/i.test(b.t.trim()))) {
      for (const b of s.blocks) {
        if (b.y <= h.y || Math.abs(b.x - h.x) > 40) continue;
        const m = b.t.trim().match(/^(\d{1,2})\.(\d{2})(?:\.(\d{4}))?$/);
        if (m) found.push({ d: +m[1], m: +m[2], y: m[3] ? +m[3] : null, raw: `Дата релиза ${m[0]}` });
      }
    }
    const seen = new Set();
    for (const f of found) {
      const y = f.y || yearNear(f.d, f.m, ref);
      const k = `${f.d}.${f.m}.${y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const hit = vs.filter((v) => v.dt.d === f.d && v.dt.m === f.m && v.dt.y === y);
      if (hit.some((v) => !v.archived)) continue;
      (hit.length ? archived : missing).push(`слайд ${s.n}: «${f.raw}»${hit.length ? ` = архивная «${hit[0].name}»` : ""}`);
    }
  }
  return { archived, missing };
}

export const readTree = () => JSON.parse(fs.readFileSync(path.join(HERE, "sums.json"), "utf8")).tree;
