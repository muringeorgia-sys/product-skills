// Проверка текстов push / SMS / email Mashina.kg без модели (Р16, решение PO 30.11.2026).
// Запуск:
//   node check_copy.mjs <тексты.json> [--max-sms 2] [--push-title 50] [--push-text 150]
//   node check_copy.mjs --sms "текст"        // одна SMS
//   node check_copy.mjs --push "заголовок" "текст"
// <тексты.json>: [{ id?, channel: "push"|"mbank_push"|"sms"|"email", title?, text, link? }]
//   или { items: [...] }. Код выхода 1 — есть problems.
import fs from "node:fs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? Number(argv[i + 1]) : d; };
const MAX_SMS = opt("--max-sms", 2);        // больше — ошибка: бюджет SMS считается по сегментам
const PUSH_TITLE = opt("--push-title", 50); // ориентир видимой длины, не лимит системы → предупреждение
const PUSH_TEXT = opt("--push-text", 150);

let items;
if (argv[0] === "--sms") items = [{ id: "sms", channel: "sms", text: argv[1] ?? "" }];
else if (argv[0] === "--push") items = [{ id: "push", channel: "push", title: argv[1] ?? "", text: argv[2] ?? "" }];
else if (argv[0] && fs.existsSync(argv[0])) {
  const j = JSON.parse(fs.readFileSync(argv[0], "utf8"));
  items = Array.isArray(j) ? j : j.items ?? [];
} else {
  console.error("usage: check_copy.mjs <тексты.json> | --sms \"текст\" | --push \"заголовок\" \"текст\"");
  process.exit(2);
}

// SMS: кириллица → UCS-2: 70 знаков на 1 SMS, далее по 67 (134 на 2, 201 на 3). Латиница/цифры (GSM-7): 160, далее по 153.
const GSM = /^[\n\r -_a-z{|}~¡£¤¥§¿ÄÅÆÇÉÑÖØÜßàäåæèéìñòöøùüΓΔΘΛΞΠΣΦΨΩ€]*$/i;
function smsSegments(t) {
  const n = [...t].length;
  if (GSM.test(t)) return n <= 160 ? 1 : Math.ceil(n / 153);
  return n <= 70 ? 1 : Math.ceil(n / 67);
}

// Запрещено правками PO (память feedback-mbank-push-copy, feedback-copy-lead-first) и ИИ-штампы.
const BANNED = [
  [/прямо в mbank/i, "«прямо в MBank» — запрет PO"],
  [/(^|[^а-яё])ещ[её] и(?![а-яё])/i,"«ещё и» — запрет PO"],
  [/\*\*|__|^#+\s|\|.*\|/m, "разметка Markdown в клиентском тексте"],
  [/!{2,}/, "«!!» — несколько восклицательных"],
  [/уникальн|лучш(ий|ая|ее) на рынке|№\s?1 в/i, "непроверяемое превосходство"],
  [/гарантир/i, "обещание гарантии — только если подтверждено источником"],
  [/(^|[^а-яё])не просто(?![а-яё])|это не .{1,40}, а /i, "ИИ-штамп «не просто / это не X, а Y»"],
  [/\{\{|\[[^\]]*(ссылка|link|имя)[^\]]*\]|TODO|XXX/i, "технический заполнитель в тексте"],
];
// Выгода в первых словах: деньги, процент, бесплатно, подарок, скидка, бонус, событие.
const LEAD = /\d|сом|%|бесплат|подар|скидк|к[еэ]шб[еэ]к|бонус|бесплатн|новое|теперь|акци|выигр|розыгрыш|билет/i;
const URL = /https?:\/\/|mashina\.kg|\bmkg\.\w+/i;

const problems = [], warnings = [], out = [];
items.forEach((it, i) => {
  const id = it.id ?? `#${i + 1}`;
  const ch = String(it.channel ?? "").toLowerCase();
  const title = String(it.title ?? ""), text = String(it.text ?? "");
  const all = `${title}\n${text}`;
  const row = { id, channel: ch };
  if (!text.trim()) problems.push(`${id}: пустой текст`);
  for (const [re, why] of BANNED) if (re.test(all)) problems.push(`${id}: ${why}`);
  const head = (title || text).split(/\s+/).slice(0, 6).join(" ");
  if (!LEAD.test(head)) warnings.push(`${id}: в первых 6 словах нет выгоды или события («${head}») — правило PO 26.11: главное в начале`);
  if (ch === "sms") {
    const seg = smsSegments(text);
    Object.assign(row, { len: [...text].length, segments: seg });
    if (seg > MAX_SMS) problems.push(`${id}: SMS ${seg} сегм. (${row.len} зн.), максимум ${MAX_SMS}`);
    if (!URL.test(text) && !it.link) problems.push(`${id}: в SMS нет ссылки`);
  } else if (ch === "push" || ch === "mbank_push") {
    Object.assign(row, { title: [...title].length, text: [...text].length });
    if (!title.trim()) problems.push(`${id}: у пуша нет заголовка`);
    if (row.title > PUSH_TITLE) warnings.push(`${id}: заголовок ${row.title} зн. > ${PUSH_TITLE} — может обрезаться`);
    if (row.text > PUSH_TEXT) warnings.push(`${id}: текст ${row.text} зн. > ${PUSH_TEXT} — может обрезаться`);
    if (title && text && text.startsWith(title)) problems.push(`${id}: текст повторяет заголовок`);
    if (!it.link && !URL.test(all)) warnings.push(`${id}: не указана ссылка (deeplink) пуша`);
  } else if (ch === "email") {
    if (!title.trim()) problems.push(`${id}: у email нет темы`);
    if (!URL.test(text) && !it.link) problems.push(`${id}: в email нет ссылки`);
  } else problems.push(`${id}: неизвестный канал «${it.channel}» (push, mbank_push, sms, email)`);
  out.push(row);
});

console.log(JSON.stringify({ checked: items.length, problems, warnings, items: out }, null, 1));
process.exit(problems.length ? 1 : 0);
