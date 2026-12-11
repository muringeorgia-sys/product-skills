// Подписанные поля разделяются только вне кавычек.
export function parseViolation(line) {
  const head = line.match(/^(\d+)\.\s+([RTD]\d+(?:\s*[,/]\s*[RTD]\d+\b)*)(?:\s+.*?)?\s+—\s+(блокер|важно|мелочь):\s*/);
  if (!head) return null;
  const body = line.slice(head[0].length);
  const marks = [];
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "«") depth++;
    if (body[i] === "»" && --depth < 0) return null;
    if (depth === 0) {
      const m = body.slice(i).match(/^ — (где|цитата|исправить): /);
      if (m) { marks.push({ label: m[1], start: i, end: i + m[0].length }); i += m[0].length - 1; }
    }
  }
  if (depth || marks.map(m => m.label).join(",") !== "где,цитата,исправить") return null;
  const reason = body.slice(0, marks[0].start).trim();
  const location = body.slice(marks[0].end, marks[1].start).trim();
  const quoteField = body.slice(marks[1].end, marks[2].start).trim();
  const fix = body.slice(marks[2].end).trim();
  const quotes = quotedField(quoteField);
  if (!reason || !location || !fix || !quotes) return null;
  return { number: Number(head[1]), principle: head[2].match(/[RTD]\d+/)[0],
    principles: head[2].match(/[RTD]\d+/g), severity: head[3],
    location, quote: quotes.join("; ") };
}

// Одна цитата или несколько цитат через запятую/точку с запятой.
function quotedField(text) {
  const quotes = [];
  let pos = 0;
  while (pos < text.length) {
    if (text[pos] !== "«") return null;
    const begin = ++pos;
    let depth = 1;
    while (pos < text.length && depth) {
      if (text[pos] === "«") depth++;
      if (text[pos] === "»") depth--;
      pos++;
    }
    if (depth) return null;
    const quote = text.slice(begin, pos - 1).trim();
    if (!quote) return null;
    quotes.push(quote);
    if (pos < text.length) {
      const separator = text.slice(pos).match(/^\s*[,;]\s*/);
      if (!separator) return null;
      pos += separator[0].length;
      if (pos === text.length) return null;
      // В реальных вердиктах после цитаты бывает пояснение «; ещё есть…».
      // Оно относится к тому же полю, но само цитатой не становится.
      if (text[pos] !== "«") return null;
    }
  }
  return quotes.length ? quotes : null;
}

const HEADING = "Нарушения (блокер → важно → мелочь, до 10; если нет — «—»):";

// Весь формат вердикта. Общий для scripts/check_verdict.mjs и check_eval.mjs --gate.
export function checkVerdict(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trimEnd().split("\n");
  const errors = [];
  const fail = (index, message) => errors.push(`строка ${index + 1}: ${message}`);
  const verdict = lines[0]?.match(/^ВЕРДИКТ: (ПРИНЯТО|ВЕРНУТЬ)$/)?.[1];
  if (!verdict) fail(0, "нужно «ВЕРДИКТ: ПРИНЯТО» или «ВЕРДИКТ: ВЕРНУТЬ»");
  if (!/^Круг: [1-9]\d*$/.test(lines[1] || "")) fail(1, "нет корректного поля «Круг: N»");
  const totals = (lines[2] || "").match(/^Итого: блокер [—–-] (\d+); важно [—–-] (\d+); мелочь [—–-] (\d+)$/);
  if (!totals) fail(2, "нет корректного поля «Итого: блокер — B; важно — V; мелочь — M»");
  const heading = lines.indexOf(HEADING);
  if (heading !== 3) fail(3, `нужен заголовок «${HEADING}»`);
  const closed = lines.findIndex(l => /^Закрыто с прошлого круга: \S.*$/.test(l));
  const conflict = lines.findIndex(l => /^Конфликт с решением PO: \S.*$/.test(l));
  if (closed <= heading || conflict !== lines.length - 1 || conflict !== closed + 1)
    fail(lines.length - 1, "в конце нужны две строки: «Закрыто с прошлого круга: …», затем «Конфликт с решением PO: …»");
  const entries = heading >= 0 && closed > heading
    ? lines.map((line, index) => ({ line, index })).slice(heading + 1, closed).filter(e => e.line.trim()) : [];
  const parsed = [];
  for (const [i, { line, index }] of entries.entries()) {
    if (entries.length === 1 && line === "—") continue;
    const item = parseViolation(line);
    if (!item) fail(index, `нарушение ${i + 1}: ${reasonOf(line)}`);
    else if (item.number !== i + 1) fail(index, `нарушение ${i + 1}: неверный номер пункта ${item.number}`);
    else parsed.push({ ...item, index });
  }
  const rank = { блокер: 0, важно: 1, мелочь: 2 };
  const unordered = parsed.find((item, i) => i > 0 && rank[item.severity] < rank[parsed[i - 1].severity]);
  if (unordered) fail(unordered.index, "нарушения должны идти в порядке: блокер → важно → мелочь");
  if (!entries.length || entries.length > 10) fail(3, "нарушения: список из 1-10 пунктов или «—»");
  if (totals) {
    const counts = totals.slice(1).map(Number);
    const actual = Object.keys(rank).map(s => parsed.filter(p => p.severity === s).length);
    if (actual.some((n, i) => n > counts[i]) || (entries.length < 10 && actual.some((n, i) => n !== counts[i])))
      fail(2, "«Итого» не совпадает со списком нарушений");
    const shouldReturn = counts[0] >= 1 || counts[1] >= 3;
    if (verdict && (verdict === "ВЕРНУТЬ") !== shouldReturn) fail(0, "вердикт не соответствует порогам важности");
  }
  return { verdict, parsed, errors };
}

// Только пояснение к ошибке: на то, что засчитывается, не влияет.
function reasonOf(line) {
  if (/ — (блокер|важно|мелочь)[^:—]+:/.test(line))
    return "важность - ровно одно слово «блокер», «важно» или «мелочь» и сразу двоеточие; уточнение - после двоеточия";
  return "не по шаблону «N. <коды> <название> — <важность>: <причина> — где: … — цитата: «…» — исправить: …»";
}
