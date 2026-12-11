// Без модели: node <путь>/evals/test_gate.mjs [папка для ручных вердиктов]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { parseViolation } from "./parse_critic.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] || "tmp/t03_gate_2026-12-04");
const expected = JSON.parse(fs.readFileSync(path.join(here, "seeded/multisend_expected.json"), "utf8"));
const rank = { блокер: 0, важно: 1, мелочь: 2 };
const rows = expected.violations.map(v => ({ ...v,
  severity: ["R1", "R2", "R3", "R7", "T1"].includes(v.principle) ? "блокер" : "важно",
})).sort((a, b) => rank[a.severity] - rank[b.severity]);
const heading = "Нарушения (блокер → важно → мелочь, до 10; если нет — «—»):";
function review(items) {
  const counts = Object.keys(rank).map(s => items.filter(v => v.severity === s).length);
  return [counts[0] || counts[1] >= 3 ? "ВЕРДИКТ: ВЕРНУТЬ" : "ВЕРДИКТ: ПРИНЯТО", "Круг: 1",
    `Итого: блокер — ${counts[0]}; важно — ${counts[1]}; мелочь — ${counts[2]}`, heading,
    ...(items.length ? items.map((v, i) => `${i + 1}. ${v.principle} — ${v.severity}: нарушено правило — где: ${v.location} — цитата: «${v.anchor}» — исправить: Исправить нарушение принципа.`) : ["—"]),
    "Закрыто с прошлого круга: —", "Конфликт с решением PO: —", ""].join("\n");
}
const good = review(rows);
const six = review(rows.slice(0, 6));
const real0612 = fs.readFileSync(path.join(here, "fixtures/critic_review_2026-12-06.md"), "utf8").replace(/\r\n/g, "\n");
const corrected0612 = real0612.split("\n")
  .filter(line => !line.startsWith("Не показана") && !line.startsWith("11."))
  .join("\n").replace("блокер для push:", "блокер: для push");
// Эталон 07.12: «блокер для push:» в нарушении 6 и «Доставлено всем» без R6.
const real0712 = fs.readFileSync(path.join(here, "fixtures/critic_review_2026-12-07.md"), "utf8").replace(/\r\n/g, "\n");
const fixed0712 = real0712.replace("блокер для push:", "блокер: для push").replace("7. T2 ", "7. T2, R6 ");
// Эталон 07.12 r3: строка вне шаблона в сыром ответе; R7 назван «последний раздел», а не заголовком.
const raw0712r3 = fs.readFileSync(path.join(here, "fixtures/critic_review_2026-12-07_r3_raw.md"), "utf8");
const final0712r3 = fs.readFileSync(path.join(here, "fixtures/critic_review_2026-12-07_r3.md"), "utf8");
const heading0712r3 = final0712r3.replace("где: последний раздел", "где: раздел «Открытые вопросы»");
const noAnchor=six.replace("«src/chat/MultiSend.tsx»","«Реализовать блок»");
const variants = [
 ["good",good,0,8],["six",six,0,6],["five",review(rows.slice(0,5)),1,5],
 ["empty",review([]),1,0],
 ["reason_anchor",noAnchor.replace("блокер: нарушено правило","блокер: обнаружен путь — src/chat/MultiSend.tsx"),1,5],
 ["quoted_reason_anchor",noAnchor.replace("блокер: нарушено правило","блокер: обнаружен путь — например — «src/chat/MultiSend.tsx»"),1,5],
 ["reference_in_title",six.replace("R1 —","R12 Простой язык (см. R1) —"),1,5],
 ["comma",good.replace("R6 —","T6, R6 —"),0,8],
 ["slash",good.replace("R6 —","T6 / R6 —"),0,8],
 ["r7_location",six.replace("где: конец документа — цитата: «Открытые вопросы»","где: «Открытые вопросы» — цитата: «Нужно ли показывать блок?»"),0,6],
 ["quoted_fix",six.replace("исправить: Исправить нарушение принципа.","исправить: «Удалить путь» — пояснение."),0,6],
 ["anchor_only_fix",noAnchor.replace("исправить: Исправить нарушение принципа.","исправить: «src/chat/MultiSend.tsx»"),1,5],
 ["real_0612",real0612,1,0],
 ["corrected_0612",fs.readFileSync(path.join(here,"fixtures/critic_review_2026-12-06_labeled.md"),"utf8"),0,7],
 ["real_0712",real0712,1,6],
 ["fixed_0712",fixed0712,0,8],
 ["final_0712_r3",final0712r3,0,7],
 ["heading_0712_r3",heading0712r3,0,8],
];
const invalid = [
 ["missing_where",good.replace(" — где: "," — ")],
 ["missing_quote",good.replace(" — цитата: "," — ")],
 ["missing_fix",good.replace(" — исправить: "," — ")],
 ["duplicate_label",good.replace(" — где: раздел 3"," — где: лишнее — где: раздел 3")],
 ["bad_severity",good.replace("блокер:","блокер для push:")],
 ["empty_reason",good.replace("блокер: нарушено правило","блокер: ")],
 ["empty_location",good.replace("где: раздел 3","где: ")],
 ["empty_fix",good.replace("исправить: Исправить нарушение принципа.","исправить: ")],
 ["empty_quote",good.replace("«src/chat/MultiSend.tsx»","«»")],
 ["extra_quote_text",good.replace("«src/chat/MultiSend.tsx»","«src/chat/MultiSend.tsx»; пояснение")],
 ["wrong_order",review([...rows.slice(5),...rows.slice(0,5)])],
 ["eleven",review([...rows,...rows.slice(0,3)])],
];
for(const [name,text] of invalid) variants.push([name,text,1]);
for(const name of fs.readdirSync(path.join(here,"fixtures")).filter(n=>/^review[12]_/.test(n)))
 variants.push([name,fs.readFileSync(path.join(here,"fixtures",name),"utf8"),1,0]);
let failures = 0;
for (const [name, text, code, caught] of variants) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "expected.json"), JSON.stringify(expected, null, 2), "utf8");
  fs.writeFileSync(path.join(dir, "critic_review.md"), text, "utf8");
  const run = spawnSync(process.execPath, [path.join(here, "check_eval.mjs"), "--gate", dir], { encoding: "utf8" });
  try {
    assert.equal(run.status, code, run.stdout + run.stderr);
    if (caught !== undefined) assert.ok(run.stdout.includes(`поймано ${caught} из 8`), run.stdout);
    const formatFail=invalid.some(v=>v[0]===name)||name==="real_0612"||name==="real_0712"||/^review[12]_/.test(name);
    assert.ok(run.stdout.includes("Формат вердикта: "+(formatFail?"FAIL":"PASS")),run.stdout);
    if(name==="r7_location") assert.ok(run.stdout.includes("| R7 | Открытые вопросы | да |"));
    if(name==="final_0712_r3") assert.ok(run.stdout.includes("| R7 | Открытые вопросы | нет |"),run.stdout);
    if(name==="heading_0712_r3") assert.ok(run.stdout.includes("| R7 | Открытые вопросы | да |"),run.stdout);
    console.log(`${name}: OK`);
  } catch (error) { failures++; console.error(`${name}: FAIL\n${error.message}`); }
}
// Сам скрипт формата: код выхода, «формат: OK» и номер строки файла при ошибке.
const script = path.join(here, "../scripts/check_verdict.mjs");
const accepted = review([]);
const scriptCases = [
  ["ok_return", good, 0, "формат: OK"],
  ["ok_accepted_empty", accepted, 0, "формат: OK"],
  ["ok_bom_crlf", "\uFEFF" + good.replace(/\n/g, "\r\n"), 0, "формат: OK"],
  ["ok_fixed_0712", fixed0712, 0, "формат: OK"],
  ["severity_first_line", good.replace("блокер:", "блокер для push:"), 1, "строка 5: нарушение 1: важность"],
  ["severity_0712", real0712, 1, "строка 10: нарушение 6: важность"],
  ["extra_line_0712_r3", raw0712r3, 1, "строка 16:"],
  ["bad_header", good.replace("Круг: 1", "Круг: первый"), 1, "строка 2:"],
  ["fenced", "```\n" + good + "```\n", 1, "строка 1:"],
  ["no_file", null, 1, "файл не прочитан"],
];
for (const [name, text, code, message] of scriptCases) {
  const file = path.join(root, `script_${name}.md`);
  if (text !== null) fs.writeFileSync(file, text, "utf8");
  const run = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  try {
    assert.equal(run.status, code, run.stdout + run.stderr);
    assert.ok(run.stdout.includes(message), run.stdout);
    console.log(`script ${name}: OK`);
  } catch (error) { failures++; console.error(`script ${name}: FAIL\n${error.message}`); }
}
// Реальные строки читаем без изменения. Тестируем тот же разбор, что в --gate.
const backtestDir = path.resolve(process.argv[3] || "tmp/critic_backtest");
const verdicts = fs.readdirSync(backtestDir).filter(name => name.endsWith("_verdict.md")).sort();
assert.ok(verdicts.length, `Нет реальных вердиктов в ${backtestDir}`);
let realCount = 0;
for (const name of verdicts) {
  const lines = fs.readFileSync(path.join(backtestDir, name), "utf8").split(/\r?\n/).filter(line => /^\d+\.\s+[RTD]\d+\b/.test(line));
  assert.ok(lines.length, `Нет строк нарушений в ${name}`);
  for (const line of lines) {
    realCount++;
    const item = parseViolation(line);
    try {
      assert.equal(item, null, `${name}: строка не разобрана\n${line}`);
    } catch (error) { failures++; console.error(`real ${name}: FAIL\n${error.message}`); }
  }
  // Полный --gate: исходные строки без правки текста и нумерации,
  // только шапка/итоги приведены к проверяемому контракту вердикта.
  const items = lines.map(parseViolation).filter(Boolean);
  const wrapper = review(items).split("\n");
  wrapper.splice(4, 1, ...lines);
  const dir = path.join(root, `real_${name.replace(/\.md$/, "")}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "expected.json"), JSON.stringify(expected), "utf8");
  fs.writeFileSync(path.join(dir, "critic_review.md"), wrapper.join("\n"), "utf8");
  const run = spawnSync(process.execPath, [path.join(here, "check_eval.mjs"), "--gate", dir], { encoding: "utf8" });
  try {
    assert.equal(run.status,1);
    assert.ok(run.stdout.includes("Формат вердикта: FAIL"),run.stdout);
    assert.ok(run.stdout.includes("поймано 0 из 8"),run.stdout);
  } catch (error) { failures++; console.error(`real --gate ${name}: FAIL\n${error.message}`); }
  console.log(`real ${name}: проверено ${lines.length} строк`);
}
console.log(`Проверок --gate: ${variants.length} ручных + ${scriptCases.length} скрипта формата + ${verdicts.length} реальных списков; реальных строк: ${realCount}; ошибок: ${failures}`);
process.exitCode = failures ? 1 : 0;
