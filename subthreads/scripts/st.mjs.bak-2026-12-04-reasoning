#!/usr/bin/env node
// Сабтреды bb: запуск дочерних тредов и управление ими из родительского треда.
// Запуск: node "$HOME/.claude/skills/subthreads/scripts/st.mjs" <команда> [...]
// Справка: ... st.mjs help
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const HELP = `Команды (цель: номер из list, id треда или all):
  spawn --title "<название>" --prompt-file <файл> [--provider codex|claude-code] [--model <id>] [--reasoning <low|medium|high|xhigh>] [--notify auto|stuck|off]
  list                         дочерние треды текущего треда: №, статус, название
  tell <цель> <текст>          написать в тред(ы); --file <файл> вместо текста; --queue — после текущего хода
  wait [<цель>] [--timeout 20m] ждать, пока тред(ы) освободятся
  stop <цель>                  остановить
  archive <цель|done>          убрать в архив; done — все свободные (idle)
  open <цель>                  ссылка @thread для чата`;

function bb(args, { json = false, allowFail = false } = {}) {
  const cli = process.env.BB_CLI;
  const [cmd, pre] = cli && existsSync(cli) && !cli.endsWith(".cmd") ? [process.execPath, [cli]] : ["bb", []];
  const full = [...pre, ...args, ...(json ? ["--json"] : [])];
  try {
    const out = execFileSync(cmd, full, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: cmd === "bb" });
    return json ? JSON.parse(out) : out.trim();
  } catch (e) {
    if (allowFail) return null;
    const msg = (e.stdout || "") + (e.stderr || "");
    console.error(msg.trim() || e.message);
    process.exit(1);
  }
}

function self() {
  const id = process.env.BB_THREAD_ID;
  if (!id) { console.error("Нет BB_THREAD_ID: запускать внутри треда bb."); process.exit(1); }
  return id;
}

function children() {
  const list = bb(["thread", "list", "--parent-thread", self()], { json: true }) || [];
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

function status(t) { return t.runtime?.displayStatus || t.status; }

function resolve(target) {
  const kids = children();
  if (!target) { console.error("Нужна цель: номер, id или all."); process.exit(1); }
  if (target === "all") return kids;
  if (target === "done") return kids.filter((t) => status(t) === "idle");
  if (/^\d+$/.test(target)) {
    const t = kids[Number(target) - 1];
    if (!t) { console.error(`Нет сабтреда №${target}. Сейчас их ${kids.length}.`); process.exit(1); }
    return [t];
  }
  const t = kids.find((k) => k.id === target);
  if (!t) { console.error(`${target} не дочерний тред этого треда.`); process.exit(1); }
  return [t];
}

function flag(args, name, def) {
  const i = args.indexOf(name);
  if (i === -1) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}
function bool(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return false;
  args.splice(i, 1);
  return true;
}

const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "spawn": {
    const title = flag(args, "--title");
    const promptFile = flag(args, "--prompt-file");
    if (!title || !promptFile) { console.error("Нужны --title и --prompt-file."); process.exit(1); }
    if (!existsSync(promptFile)) { console.error(`Нет файла ${promptFile}`); process.exit(1); }
    const a = ["thread", "spawn", "--parent-self", "--title", title, "--prompt-file", promptFile,
      "--project", process.env.BB_PROJECT_ID, "--environment", process.env.BB_ENVIRONMENT_ID,
      "--parent-notifications", flag(args, "--notify", "auto")];
    const provider = flag(args, "--provider");
    const model = flag(args, "--model");
    const reasoning = flag(args, "--reasoning");
    if (provider) a.push("--provider", provider);
    if (model) a.push("--model", model);
    if (reasoning) a.push("--reasoning-level", reasoning);
    const r = bb(a, { json: true });
    const id = r.thread?.id || r.id;
    console.log(`Запущен: ${title} — @thread:${id}`);
    break;
  }
  case "list": {
    const kids = children();
    if (!kids.length) { console.log("Сабтредов нет."); break; }
    console.log("№\tстатус\tпровайдер\tid\tназвание");
    kids.forEach((t, i) => console.log(`${i + 1}\t${status(t)}${t.hasPendingInteraction ? " (ждёт ответа)" : ""}\t${t.providerId}\t${t.id}\t${t.title || t.titleFallback || "-"}`));
    break;
  }
  case "tell": {
    const queue = bool(args, "--queue");
    const file = flag(args, "--file");
    const [target, ...rest] = args;
    const text = file ? readFileSync(file, "utf8") : rest.join(" ");
    if (!text.trim()) { console.error("Пустое сообщение."); process.exit(1); }
    for (const t of resolve(target)) {
      bb(["thread", "tell", t.id, text, "--mode", queue ? "queue" : "auto"]);
      console.log(`→ ${t.title || t.id}`);
    }
    break;
  }
  case "wait": {
    const timeout = flag(args, "--timeout", "20m");
    const targets = resolve(args[0] || "all");
    for (const t of targets) {
      const r = bb(["thread", "wait", t.id, "--timeout", timeout], { allowFail: true });
      console.log(`${r === null ? "не дождался / ошибка" : "свободен"}: ${t.title || t.id}`);
    }
    break;
  }
  case "stop": {
    for (const t of resolve(args[0])) { bb(["thread", "stop", t.id], { allowFail: true }); console.log(`стоп: ${t.title || t.id}`); }
    break;
  }
  case "archive": {
    for (const t of resolve(args[0])) { bb(["thread", "archive", t.id]); console.log(`в архив: ${t.title || t.id}`); }
    break;
  }
  case "open": {
    for (const t of resolve(args[0])) console.log(`@thread:${t.id} — ${t.title || ""}`);
    break;
  }
  default:
    console.log(HELP);
}
