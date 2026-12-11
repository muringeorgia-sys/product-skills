// ds-test:description
// 11-description.js · слой «description ↔ свойства» · только чтение.
// Что делает: сверяет description набора в Figma с его свойствами.
// Ошибки (ok=false):
//   noDescription  — description пустой;
//   noVariantsBlock — нет блока VARIANTS_LABEL (по стандарту карточки свои блоки РАЗМЕРЫ, СОСТОЯНИЯ и т. п. лежат внутри него);
//   missingValues  — значение оси варианта не упомянуто в блоке VARIANTS_LABEL (пример: у Size есть SM, в тексте нет);
//   missingAxes    — имя оси не упомянуто нигде в description (пример: ось role не описана) — только при CHECK_AXIS_NAMES.
// Сигналы:
//   missingProps   — булево, текстовое или instance swap свойство не упомянуто нигде в description;
//   unknownLabels  — метки блоков вида «СЛОВО:» вне KNOWN_LABELS (возможно, блок надо убрать внутрь VARIANTS_LABEL).
// Если блока VARIANTS_LABEL нет, значения ищутся по всему тексту, чтобы показать, что не описано совсем.
const SET_IDS = ['']; // наборы и одиночные компоненты; страница любая (description читается без переключения страницы)
const VARIANTS_LABEL = 'ВАРИАНТЫ';
const KNOWN_LABELS = ['НАЗНАЧЕНИЕ', 'ГДЕ', 'ВАРИАНТЫ', 'КАК', 'УСТРОЙСТВО', 'ТОКЕНЫ', 'НЕ ДЛЯ', 'ПРАВИЛА'];
// KNOWN_LABELS — 8 блоков карточки (references/card-standard.md); свои блоки DS продукта (РАЗМЕРЫ, СОСТОЯНИЯ) — внутри ВАРИАНТЫ
const CHECK_AXIS_NAMES = true;
const IGNORE_VALUES = /^(default|true|false)$/i; // значения, которые не обязаны упоминаться
const MAX_EX = 8;

const norm = s => s.toLowerCase().replace(/ё/g, 'е');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentioned = (text, word) => new RegExp('(^|[^\\p{L}\\p{N}])' + esc(norm(word)) + '($|[^\\p{L}\\p{N}])', 'u').test(norm(text));
const labelRe = /(^|\n)\s*([A-ZА-ЯЁ][A-ZА-ЯЁ \-]{1,30}):/g;

const res = {}, errors = [];
for (const id of SET_IDS) {
  const node = id ? await figma.getNodeByIdAsync(id) : null;
  if (!node || (node.type !== 'COMPONENT_SET' && node.type !== 'COMPONENT')) { errors.push('узел ' + id + ' не набор и не компонент'); continue; }
  const owner = node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node;
  const text = owner.description || '';
  const R = { noDescription: [], noVariantsBlock: [], missingValues: [], missingAxes: [], missingProps: [], unknownLabels: [] };
  if (!text.trim()) R.noDescription.push(owner.name);
  // блоки по меткам
  const marks = [...text.matchAll(labelRe)].map(m => ({ label: m[2].trim(), at: m.index + m[0].length }));
  for (const m of marks) if (!KNOWN_LABELS.includes(m.label)) R.unknownLabels.push(m.label);
  const vi = marks.findIndex(m => m.label === VARIANTS_LABEL);
  let block = text;
  if (vi < 0) { if (text.trim()) R.noVariantsBlock.push(owner.name); }
  else {
    // блок ВАРИАНТЫ идёт до следующей известной метки; неизвестные метки (РАЗМЕРЫ, СОСТОЯНИЯ) считаются его частью
    const next = marks.slice(vi + 1).find(m => KNOWN_LABELS.includes(m.label));
    block = text.slice(marks[vi].at, next ? next.at - next.label.length - 1 : text.length);
  }
  const defs = owner.componentPropertyDefinitions;
  for (const [k, d] of Object.entries(defs)) {
    const name = k.split('#')[0];
    if (d.type === 'VARIANT') {
      if (CHECK_AXIS_NAMES && !mentioned(text, name)) R.missingAxes.push(name);
      for (const v of d.variantOptions) if (!IGNORE_VALUES.test(v) && !mentioned(block, v)) R.missingValues.push(name + '=' + v);
    } else if (!mentioned(text, name)) R.missingProps.push(name + ' (' + d.type + ')');
  }
  const counts = {}, ex = {};
  for (const k of Object.keys(R)) { counts[k] = R[k].length; if (R[k].length) ex[k] = R[k].slice(0, MAX_EX); }
  const hard = ['noDescription', 'noVariantsBlock', 'missingValues'].concat(CHECK_AXIS_NAMES ? ['missingAxes'] : []);
  res[owner.name] = { id: owner.id, chars: text.length, counts, ex, ok: hard.every(k => R[k].length === 0) };
}
return { tool: 'ds-test:description', sets: res, errors, ok: errors.length === 0 && Object.values(res).every(r => r.ok) };
