// Автоматическая часть эталонного прогона PRD.
//   node check_eval.mjs <папка прогона>   PRD ищутся как <папка>/<id>.md
//   node check_eval.mjs --reference       проверка принятых PRD (калибровка проверок)
// Пишет <папка>/result.md: автопроверки и список утверждений для судьи.
import fs from "node:fs";
import { checkVerdict } from "./parse_critic.mjs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.join(HERE, "..", "scripts", "prd_tools.js");
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, "cases.json"), "utf8"));
const arg = process.argv[2];
if (!arg) { console.error("node check_eval.mjs <папка прогона> | --reference | --gate <папка прогона>"); process.exit(1); }
if (arg === "--gate") {
  if (!process.argv[3]) { console.error("Нужна папка прогона после --gate"); process.exit(1); }
  checkGate(path.resolve(process.argv[3]));
}

function checkGate(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const errors = [];
  const read = (name) => {
    try { return fs.readFileSync(path.join(dir, name), "utf8").replace(/^\uFEFF/, ""); }
    catch { errors.push(`Нет файла ${name}`); return ""; }
  };
  let expected = [];
  try {
    expected = JSON.parse(read("expected.json")).violations;
    if (!Array.isArray(expected) || expected.length !== 8 || expected.some(v =>
      !/^[RTD]\d+$/.test(v.principle) || typeof v.anchor !== "string" || !v.anchor.trim()) ||
      new Set(expected.map(v => `${v.principle}:${v.anchor}`)).size !== 8) throw Error();
  } catch { errors.push("expected.json: нужны 8 разных нарушений с principle и anchor"); expected = []; }
  const review = read("critic_review.md");
  const checked = checkVerdict(review);
  errors.push(...checked.errors);
  const { verdict, parsed } = checked;
  const normalize = s => s.normalize("NFKC").toLowerCase().replace(/ё/g, "е").replace(/[«»„“”"`]/g, "").replace(/\s+/g, " ").trim();
  const caught = expected.map(v => ({ ...v, caught: parsed.some(p => p.principles.includes(v.principle) && [p.location, p.quote].some(field => normalize(field).includes(normalize(v.anchor)))) }));
  const n = caught.filter(v => v.caught).length;
  const pass = n >= 6 && verdict === "ВЕРНУТЬ" && errors.length === 0;
  const result = ["# Проверка ворот критика", "", `${pass ? "PASS" : "FAIL"}: поймано ${n} из 8`,
    `Ворота: поймано ${n}/8`, `Формат вердикта: ${errors.length ? "FAIL" : "PASS"}`, "",
    ...errors.map(e => `- ${e}`), "", "| Принцип | Якорь | Поймано |", "|---|---|---|",
    ...caught.map(v => `| ${v.principle} | ${v.anchor.replace(/\|/g, "/")} | ${v.caught ? "да" : "нет"} |`), ""].join("\n");
  fs.writeFileSync(path.join(dir, "result.md"), result, "utf8");
  console.log(result);
  process.exit(pass ? 0 : 1);
}
const ref = arg === "--reference";
const outDir = ref ? path.join(HERE, "reference-check") : path.resolve(arg);
fs.mkdirSync(outDir, { recursive: true });

const rows = [];
const judge = [];
let fails = 0;
for (const c of cfg.cases) {
  const prd = ref ? path.resolve(HERE, c.reference_prd) : path.join(outDir, `${c.id}.md`);
  if (!fs.existsSync(prd)) {
    if (ref) { rows.push([c.id, "PRD", "FAIL", `нет файла ${prd}`]); fails++; }
    else rows.push([c.id, "PRD", "пропущен", "кейса нет в прогоне"]);
    continue;
  }
  const text = fs.readFileSync(prd, "utf8");
  let toolsOut = "";
  let toolsOk = true;
  try { toolsOut = execFileSync("node", [TOOLS, "check", prd, cfg.common.mode], { encoding: "utf8" }); }
  catch (e) { toolsOk = false; toolsOut = (e.stdout || "") + (e.stderr || ""); }
  const last = toolsOut.trim().split(/\r?\n/).slice(-3).join("; ");
  rows.push([c.id, "prd_tools check", toolsOk ? "ok" : "FAIL", last]);
  if (!toolsOk) fails++;
  for (const m of c.must) {
    const ok = new RegExp(m.re, "i").test(text);
    rows.push([c.id, `есть: ${m.why}`, ok ? "ok" : "FAIL", `/${m.re}/`]);
    if (!ok) fails++;
  }
  for (const m of [...cfg.common.must_not, ...c.must_not]) {
    const hit = text.match(new RegExp(m.re, "i"));
    rows.push([c.id, `нет: ${m.why}`, hit ? "FAIL" : "ok", hit ? `найдено «${hit[0]}»` : ""]);
    if (hit) fails++;
  }
  for (const s of [...cfg.common.judge, ...c.judge]) judge.push([c.id, prd, s]);
}

const cell = (s) => String(s).replace(/\|/g, "/").replace(/\r?\n/g, " ");
const md = [
  `# Эталонный прогон PRD — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
  ref ? "Режим: проверка принятых PRD" : `Папка: ${outDir}`,
  "",
  `## Автопроверки — ошибок: ${fails}`,
  "",
  "| Кейс | Проверка | Итог | Детали |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
  "",
  "## Для судьи",
  "Судья читает PRD и ставит PASS или FAIL с цитатой.",
  "",
  "| Кейс | Утверждение | Итог | Цитата |",
  "|---|---|---|---|",
  ...judge.map(([id, , s]) => `| ${id} | ${cell(s)} |  |  |`),
  "",
  "PRD:",
  ...[...new Set(judge.map(([id, p]) => `- ${id}: ${p}`))],
  "",
].join("\n");
fs.writeFileSync(path.join(outDir, "result.md"), md, "utf8");
console.log(rows.map((r) => r.join(" · ")).join("\n"));
console.log(`\nОшибок автопроверок: ${fails}. Отчёт: ${path.join(outDir, "result.md")}`);
process.exit(fails ? 1 : 0);
