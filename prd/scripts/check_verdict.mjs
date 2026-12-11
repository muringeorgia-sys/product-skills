// Формат вердикта критика, без модели: node check_verdict.mjs <путь к critic_review.md>
// Код 0 - «формат: OK», код 1 - ошибки по строкам. Разбор общий с эталоном ворот.
import fs from "node:fs";
import { checkVerdict } from "../evals/parse_critic.mjs";

const file = process.argv[2];
let errors;
if (!file) errors = ["нужен путь: node check_verdict.mjs <critic_review.md>"];
else {
  try { errors = checkVerdict(fs.readFileSync(file, "utf8")).errors; }
  catch (e) { errors = [`файл не прочитан: ${e.message}`]; }
}
console.log(errors.length ? ["формат: FAIL", ...errors.map(e => `- ${e}`)].join("\n") : "формат: OK");
process.exitCode = errors.length ? 1 : 0;
