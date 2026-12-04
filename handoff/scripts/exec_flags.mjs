#!/usr/bin/env node
// Печатает флаги bb thread spawn с моделью, reasoning, тиром и режимом прав
// из последнего хода треда (событие client/turn/requested → data.execution).
// Использование: node exec_flags.mjs [thread_id]   (по умолчанию $BB_THREAD_ID)
// --json — вывести объект execution вместо флагов.
import { execSync } from "node:child_process";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const id = args.find((a) => !a.startsWith("--")) || process.env.BB_THREAD_ID;
if (!/^thr_[a-z0-9]+$/.test(id || "")) { console.error("нет корректного thread id и BB_THREAD_ID"); process.exit(2); }

let after = 0, last = null;
for (let page = 0; page < 1000; page++) {
  const out = execSync(`bb thread log ${id} --json --limit 500 --after-seq ${after}`,
    { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  const events = JSON.parse(out);
  if (!Array.isArray(events) || events.length === 0) break;
  for (const e of events) {
    if (e.type === "client/turn/requested" && e.data?.execution?.model) last = e.data.execution;
    if (e.seq > after) after = e.seq;
  }
  if (events.length < 500) break;
}
if (!last) { console.error("execution не найден"); process.exit(1); }
if (asJson) { console.log(JSON.stringify(last)); process.exit(0); }

const flags = [];
if (last.model) flags.push("--model", last.model);
if (last.reasoningLevel) flags.push("--reasoning-level", last.reasoningLevel);
if (last.serviceTier) flags.push("--service-tier", last.serviceTier);
if (last.permissionMode) flags.push("--permission-mode", last.permissionMode);
console.log(flags.join(" "));
