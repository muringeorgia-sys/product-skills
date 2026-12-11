#!/usr/bin/env node
// Сабтреды bb: запуск дочерних тредов и управление ими из родительского треда.
// Запуск: node "$HOME/.claude/skills/subthreads/scripts/st.mjs" <команда> [...]
// Справка: ... st.mjs help
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, delimiter } from "node:path";

const HELP = `Команды (цель: номер из list, id треда или all):
  spawn --title "<название>" --prompt-file <файл> [--provider codex|claude-code|acp-codex-personal|acp-claude-api] [--model <id>] [--reasoning <low|medium|high|xhigh|max>] [--notify auto|stuck|off]
  spawn ... [--route <роль>] [--dry]  явные provider/model/reasoning главнее маршрута
  respawn <цель> --route <роль> --prompt-file <файл> [--dry]  перезапуск на следующем пуле; provider/model/reasoning только из pick
  list                         дочерние треды текущего треда: №, статус, название
  tell <цель> <текст>          написать в тред(ы); --file <файл> вместо текста; --queue — после текущего хода
  wait [<цель>] [--timeout 20m] ждать, пока тред(ы) освободятся
  stop <цель>                  остановить
  archive <цель|done>          убрать в архив; done — все свободные (idle)
  open <цель>                  ссылка @thread для чата`;

// Windows bb.cmd is a Node shim. Run its adjacent entrypoint directly,
// so titles, paths and prompts remain single argv entries without cmd quoting.
function bbInvocation() {
  let cli = process.env.BB_CLI;
  if (!cli || !existsSync(cli)) {
    if (process.platform !== "win32") return ["bb", []];
    cli = (process.env.PATH || process.env.Path || "").split(delimiter)
      .map((dir) => dir.replace(/^"|"$/g, ""))
      .flatMap((dir) => [join(dir, "bb.exe"), join(dir, "bb"), join(dir, "bb.cmd")])
      .find((path) => existsSync(path));
  }
  if (!cli) throw new Error("Не найдена точка входа bb в PATH; задайте BB_CLI.");
  if (/\.(cmd|bat)$/i.test(cli)) {
    const entry = cli.replace(/\.(cmd|bat)$/i, "");
    if (!existsSync(entry)) throw new Error("Нет Node-точки входа рядом с " + cli + "; задайте BB_CLI на скрипт bb.");
    cli = entry;
  }
  return /\.exe$/i.test(cli) ? [cli, []] : [process.execPath, [cli]];
}

function bb(args, { json = false, allowFail = false, input } = {}) {
  const [cmd, pre] = bbInvocation();
  const full = [...pre, ...args, ...(json ? ["--json"] : [])];
  try {
    const out = execFileSync(cmd, full, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], shell: false, windowsHide: true });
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
  if (!v || !v.trim() || v.startsWith("--")) {
    console.error("Нужно значение " + name + ".");
    process.exit(1);
  }
  args.splice(i, 2);
  return v;
}
function bool(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return false;
  args.splice(i, 1);
  return true;
}

function pickRoute(role, skip) {
  const path = fileURLToPath(new URL("../../orchestrator/scripts/pick.mjs", import.meta.url));
  if (!existsSync(path)) { console.error("Маршрутизатор pick.mjs не найден: " + path); process.exit(1); }
  const r = spawnSync(process.execPath, [path, role, "--json", ...(skip ? ["--skip", skip] : [])], { encoding: "utf8", windowsHide: true });
  let picked;
  try { picked = JSON.parse((r.stdout || "").replace(/^\uFEFF/, "")); }
  catch { console.error("Ошибка pick.mjs: " + (r.error?.message || r.stderr || r.stdout || "нет JSON")); process.exit(1); }
  if (r.status === 2) {
    console.error("ждать до " + (picked.nextReset || "неизвестного времени") + ": " + (picked.reasons || []).join("; "));
    process.exit(2);
  }
  if (r.status !== 0 || picked.waiting || !picked.provider || !picked.model) {
    console.error("Ошибка pick.mjs: " + (r.stderr || JSON.stringify(picked))); process.exit(1);
  }
  return picked;
}

const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "spawn":
  case "respawn": {
    const dry = bool(args, "--dry");
    const route = flag(args, "--route");
    const explicitFlags = ["--provider", "--model", "--reasoning"].filter((name) => args.includes(name));
    if (cmd === "respawn" && explicitFlags.length) {
      console.error("В respawn запрещены " + explicitFlags.join(", ") + ": провайдер, модель и уровень выбирает только pick.mjs с --skip.");
      process.exit(1);
    }
    let old;
    if (cmd === "respawn") {
      if (!route) { console.error("Для respawn нужен --route."); process.exit(1); }
      const targets = resolve(args.shift());
      if (targets.length !== 1) { console.error("Для respawn нужна одна цель."); process.exit(1); }
      old = targets[0];
      if (!old.providerId) { console.error("Неизвестен провайдер старого треда."); process.exit(1); }
    }
    const explicitTitle = flag(args, "--title");
    const title = old ? (old.title || old.titleFallback || old.id) + " (перезапуск)" : explicitTitle;
    const promptFile = flag(args, "--prompt-file");
    if ((!title || !promptFile) && !(dry && !route && !old)) { console.error("Нужны --title и --prompt-file."); process.exit(1); }
    if (promptFile && !existsSync(promptFile)) { console.error(`Нет файла ${promptFile}`); process.exit(1); }
    const originalPrompt = promptFile ? readFileSync(promptFile, "utf8") : undefined;
    const prompt = old ? "Продолжение после упора в лимит: сначала прочитай файл прогресса и результаты в папке тикета, не начинай заново\n\n" + originalPrompt : undefined;
    const picked = route ? pickRoute(route, old?.providerId) : null;
    const a = ["thread", "spawn", "--parent-self", "--title", title, "--prompt-file", old ? "-" : promptFile,
      "--project", process.env.BB_PROJECT_ID, "--environment", process.env.BB_ENVIRONMENT_ID,
      "--parent-notifications", flag(args, "--notify", "auto")];
    const provider = flag(args, "--provider", picked?.provider);
    const model = flag(args, "--model", picked?.model);
    const reasoning = flag(args, "--reasoning", picked?.reasoning);
    if (provider) a.push("--provider", provider);
    if (model) a.push("--model", model);
    if (reasoning) a.push("--reasoning-level", reasoning);
    if (picked) {
      console.log("Предложенный пул pick.mjs: " + picked.pool + " — " + picked.reason);
      console.log("Итоговый провайдер: " + provider + (explicitFlags.includes("--provider") ? " (задан явно через --provider)" : " (из pick.mjs)"));
    }
    if (dry) {
      if (old) console.log("DRY: stop " + old.id + "; archive " + old.id + "; pick --skip " + old.providerId);
      console.log("DRY: " + [provider, model, reasoning].filter(Boolean).join(" "));
      console.log(JSON.stringify({ command: a, promptFile, ...(old ? { prompt } : {}) }, null, 2));
      break;
    }
    // ACP-провайдеры (acp-claude-api, acp-codex-personal): bb молча отбрасывает уровень,
    // если ещё не узнал уровни модели. Узнаём заранее и падаем, если уровня нет.
    if (reasoning && provider?.startsWith("acp-") && model) {
      const ms = bb(["provider", "models", provider, "--selected-model", model], { json: true });
      const m = (Array.isArray(ms) ? ms : []).find((x) => x.id === model || x.model === model);
      const levels = (m?.supportedReasoningEfforts || []).map((e) => e.reasoningEffort);
      if (!levels.includes(reasoning)) {
        console.error(`${provider} / ${model}: уровня ${reasoning} нет (есть: ${levels.join(", ") || "не определены"}).`);
        process.exit(1);
      }
    }
    if (old) {
      bb(["thread", "stop", old.id]);
      bb(["thread", "archive", old.id]);
    }
    const r = bb(a, { json: true, input: prompt });
    const id = r.thread?.id || r.id;
    try {
      appendFileSync(fileURLToPath(new URL("../spawn_log.jsonl", import.meta.url)), JSON.stringify({
        at: new Date().toISOString(), thread_id: id, title, prompt_file: promptFile,
        provider: provider || null, model: model || null, reasoning: reasoning || null,
        route: route || null, parent_thread_id: process.env.BB_THREAD_ID || null, command: cmd
      }) + "\n", "utf8");
    } catch { /* Logging must not change spawn behavior or stdout. */ }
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
