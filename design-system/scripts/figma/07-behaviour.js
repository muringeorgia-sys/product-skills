// ds-test:behaviour
// 07-behaviour.js · слой «поведение» · ЗАПИСЬ (создаёт тестовые кадры __TEST_* на тестовой странице).
// Запускать, только если запись в этот файл Figma разрешена правилами проекта и паспортом DS.
// Что делает: на тестовой странице строит по кадру __TEST_<режим> на каждый режим темы. В кадре ячейки-кейсы:
//   variant  — каждый вариант набора как есть (до MAX_VARIANTS);
//   bool     — каждое булево свойство, переключённое против значения по умолчанию; плюс «все вкл» и «все выкл»;
//   swap     — каждое INSTANCE_SWAP свойство с заменой на SWAP_COMPONENT_ID (или первое из preferredValues свойства:
//              опубликованное — импорт по key, локальное неопубликованное — поиск по key в файле);
//              цель — первая, отличная от текущей иконки варианта; все совпадают — в skipped;
//   «все булевы вкл/выкл» — только свойства со слоем на этой базе, если таких больше одного;
//   text     — каждое текстовое свойство с LONG_TEXT (и во вложенных выставленных экземплярах);
//   width    — ширина NARROW_W и WIDE_W (FIXED) и Fill container в контейнере ширины WIDE_W.
// Кейсы bool / swap / text / width строятся на варианте по умолчанию и на каждом значении оси SIZE_AXIS.
// bool и swap — только на тех из них, где есть слой со ссылкой на свойство; если такого слоя нет ни в одном,
// кейс строится на варианте, где слой есть (ближайшем к варианту по умолчанию). Свойство без слоя — в skipped.
// Возвращает id кадров → дальше: 10-layout-check.js по этим id, крупные скриншоты кадров, затем 07-cleanup.js.
const SET_ID = '';            // набор (COMPONENT_SET) или одиночный COMPONENT
const TEST_PAGE_ID = '';      // отдельная тестовая страница; '' — создать страницу TEST_PAGE_NAME
const TEST_PAGE_NAME = '__TEST ds';
const RUN_ID = '';            // метка запуска; '' — создать. Кадры: __TEST_<RUN_ID>_<режим>. 07-cleanup удаляет только их (параллельные исполнители не мешают друг другу)
const THEME_COLLECTION = '';  // имя коллекции цвета с режимами; '' — единственная локальная коллекция с режимом /dark|тёмн/i (их несколько — ошибка, задай имя)
const LONG_TEXT = 'Очень длинная подпись, которая не помещается в одну строку и проверяет перенос и обрезку';
const NARROW_W = 80, WIDE_W = 480;
const SIZE_AXIS = /^(size|размер)$/i;
const SWAP_COMPONENT_ID = ''; // id компонента для замены иконки; '' — preferredValues свойства
const MAX_VARIANTS = 120;
const LABEL_FONT = { family: 'Inter', style: 'Regular' }; // шрифт подписей ячеек

let set = SET_ID ? await figma.getNodeByIdAsync(SET_ID) : null;
if (set && set.type === 'COMPONENT' && set.parent && set.parent.type === 'COMPONENT_SET') set = set.parent; // вариант → его набор
if (!set || (set.type !== 'COMPONENT_SET' && set.type !== 'COMPONENT')) return { tool: 'ds-test:behaviour', error: 'SET_ID не набор и не компонент: ' + SET_ID };
// коллекция темы — до создания страницы: ошибка не оставит пустую страницу
const cols = await figma.variables.getLocalVariableCollectionsAsync();
const darkCols = cols.filter(c => c.modes.some(m => /dark|тёмн|темн/i.test(m.name)));
if (THEME_COLLECTION && !cols.some(c => c.name === THEME_COLLECTION)) return { tool: 'ds-test:behaviour', error: 'THEME_COLLECTION не найдена: ' + THEME_COLLECTION + '; локальные коллекции: ' + cols.map(c => c.name).join(' | ') };
if (!THEME_COLLECTION && darkCols.length > 1) return { tool: 'ds-test:behaviour', error: 'в файле несколько коллекций с режимом Dark — задай THEME_COLLECTION: ' + darkCols.map(c => c.name).join(' | ') };
const themeCol = THEME_COLLECTION ? cols.find(c => c.name === THEME_COLLECTION) : darkCols[0];
const modes = themeCol ? themeCol.modes : [{ name: 'default', modeId: null }];
let page = TEST_PAGE_ID ? await figma.getNodeByIdAsync(TEST_PAGE_ID) : null;
const createdPage = !page;
if (page && page.type !== 'PAGE') return { tool: 'ds-test:behaviour', error: 'TEST_PAGE_ID не страница' };
if (!page) { page = figma.createPage(); page.name = TEST_PAGE_NAME; }
await figma.setCurrentPageAsync(page);

const skipped = [], errors = [];
let labels = true;
try { await figma.loadFontAsync(LABEL_FONT); } catch (e) { labels = false; skipped.push('подписи ячеек: шрифт ' + LABEL_FONT.family + ' недоступен'); }
const loaded = new Set();
const loadFontsOf = async inst => {
  for (const t of inst.findAllWithCriteria({ types: ['TEXT'] })) {
    const fonts = t.fontName === figma.mixed ? t.getStyledTextSegments(['fontName']).map(s => s.fontName) : [t.fontName];
    for (const f of fonts) { const k = f.family + '|' + f.style; if (!loaded.has(k)) { await figma.loadFontAsync(f); loaded.add(k); } }
  }
};

const variants = set.type === 'COMPONENT_SET' ? set.children.filter(c => c.type === 'COMPONENT') : [set];
const defs = set.componentPropertyDefinitions;
const def = set.type === 'COMPONENT_SET' ? (set.defaultVariant || variants[0]) : set;
const sizeAxis = Object.keys(defs).find(k => defs[k].type === 'VARIANT' && SIZE_AXIS.test(k));
const bases = [def];
if (sizeAxis) for (const val of defs[sizeAxis].variantOptions) {
  const want = Object.assign({}, def.variantProperties, { [sizeAxis]: val });
  const v = variants.find(x => x.variantProperties && Object.keys(want).every(k => x.variantProperties[k] === want[k]));
  if (v && !bases.includes(v)) bases.push(v);
}
const boolKeys = Object.keys(defs).filter(k => defs[k].type === 'BOOLEAN');
const textKeys = Object.keys(defs).filter(k => defs[k].type === 'TEXT');
const swapKeys = Object.keys(defs).filter(k => defs[k].type === 'INSTANCE_SWAP');

// слои со ссылкой на свойство (visible / characters / mainComponent) — по варианту
const refCache = new Map();
const refs = v => {
  if (!refCache.has(v)) { const r = new Set(); for (const n of [v, ...v.findAll(() => true)]) { const p = n.componentPropertyReferences; if (p) for (const val of Object.values(p)) r.add(val); } refCache.set(v, r); }
  return refCache.get(v);
};
// вариант, где свойство есть, ближайший к варианту по умолчанию (больше совпавших осей)
const closest = k => {
  let best = null, score = -1;
  for (const v of variants) {
    if (!refs(v).has(k)) continue;
    const sc = v.variantProperties && def.variantProperties ? Object.keys(def.variantProperties).filter(a => v.variantProperties[a] === def.variantProperties[a]).length : 0;
    if (sc > score) { best = v; score = sc; }
  }
  return best;
};

// цель замены по каждому INSTANCE_SWAP: SWAP_COMPONENT_ID → preferredValues свойства (импорт по key, затем локальный по key)
let localByKey = null;
const findLocal = async (type, key) => {
  if (!localByKey) {
    // use_figma: loadAllPagesAsync нет — обходим страницы через setCurrentPageAsync и возвращаемся на тестовую
    const m = new Map(); // индекс публикуется только после полного обхода; тестовая страница возвращается и при ошибке
    try { for (const p of figma.root.children) { await figma.setCurrentPageAsync(p); for (const n of p.findAllWithCriteria({ types: ['COMPONENT', 'COMPONENT_SET'] })) m.set(n.type + ':' + n.key, n); } }
    finally { await figma.setCurrentPageAsync(page); }
    localByKey = m;
  }
  return localByKey.get(type + ':' + key) || null;
};
const swapTargets = {};   // k → есть хотя бы одна цель замены
const swapCands = {};     // k → найденные цели по порядку (SWAP_COMPONENT_ID или preferredValues)
const prefIdx = {};
let fixedTarget = null;
if (swapKeys.length && SWAP_COMPONENT_ID) { const c = await figma.getNodeByIdAsync(SWAP_COMPONENT_ID); if (c && c.type === 'COMPONENT') fixedTarget = c; else skipped.push('swap: SWAP_COMPONENT_ID ' + SWAP_COMPONENT_ID + ' не компонент — беру preferredValues'); }
// следующая цель из preferredValues: импорт по key, затем локальный по key; false — список исчерпан
const resolveNext = async k => {
  const pvs = fixedTarget ? [] : defs[k].preferredValues || [];
  while ((prefIdx[k] = prefIdx[k] || 0) < pvs.length) {
    const pv = pvs[prefIdx[k]++]; let t = null;
    try { t = pv.type === 'COMPONENT' ? await figma.importComponentByKeyAsync(pv.key) : (await figma.importComponentSetByKeyAsync(pv.key)).defaultVariant; } catch (e) {}
    if (!t) { const loc = await findLocal(pv.type, pv.key); t = loc ? (loc.type === 'COMPONENT_SET' ? loc.defaultVariant : loc) : null; }
    if (t) { swapCands[k].push(t); return true; }
  }
  return false;
};
// текущая иконка варианта: значение свойства на временном экземпляре (у вариантов оно может отличаться от defaultValue набора).
// Ошибка — в errors по варианту и свойству, прогон продолжается; неудалённый экземпляр — в leftoverIds (уходит в createdNodeIds).
const leftoverIds = [];
const currentValue = (v, k, where) => {
  let i = null;
  try {
    i = v.createInstance();
    const p = i.componentProperties && i.componentProperties[k];
    if (!p || p.value === undefined) { skipped.push('swap: ' + where + ' — у экземпляра нет значения свойства, текущая иконка неизвестна — замена не проверена'); return { ok: false }; }
    return { ok: true, value: p.value };
  } catch (e) { errors.push('swap · ' + where + ' · подготовка: ' + String(e.message || e).slice(0, 160)); return { ok: false }; }
  finally {
    if (i) { try { i.remove(); } catch (e) { leftoverIds.push(i.id); errors.push('swap · ' + where + ' · временный экземпляр ' + i.id + ' не удалён: ' + String(e.message || e).slice(0, 120)); } }
  }
};
// цель для варианта: первая, отличная от его текущей иконки; null — все цели совпадают; undefined — значение не прочитано
const pickTarget = async (v, k, where) => {
  const r = currentValue(v, k, where);
  if (!r.ok) return undefined;
  const cur = r.value;
  try {
    for (let n = 0; ; n++) {
      if (n >= swapCands[k].length && !(await resolveNext(k))) return null;
      if (swapCands[k][n].id !== cur) return swapCands[k][n];
    }
  } catch (e) { errors.push('swap · ' + where + ' · поиск цели: ' + String(e.message || e).slice(0, 160)); return undefined; }
};
for (const k of swapKeys) {
  swapCands[k] = fixedTarget ? [fixedTarget] : [];
  // заранее — до первой цели, отличной от defaultValue набора (как раньше); остальные — по требованию варианта
  try { while (!swapCands[k].some(t => t.id !== defs[k].defaultValue) && await resolveNext(k)) {} }
  catch (e) { errors.push('swap · ' + k.split('#')[0] + ' · поиск цели: ' + String(e.message || e).slice(0, 160)); }
  if (swapCands[k].length) swapTargets[k] = true; else skipped.push('swap: ' + k.split('#')[0] + ' — нет SWAP_COMPONENT_ID и preferredValues не найдены ни импортом, ни в файле — замена не проверена');
}

// кейсы: [группа, подпись, база, функция настройки экземпляра, ширина]
const cases = [];
for (const v of variants.slice(0, MAX_VARIANTS)) cases.push(['variant', v.name, v, null, null]);
if (variants.length > MAX_VARIANTS) skipped.push('variant: показаны ' + MAX_VARIANTS + ' из ' + variants.length);
const boolCase = (tag, b, k) => ['bool', tag + ' · ' + k.split('#')[0] + '=' + !defs[k].defaultValue, b, i => i.setProperties({ [k]: !defs[k].defaultValue }), null];
// swap: цель выбирается под текущую иконку варианта; совпадает со всеми целями — в skipped, кейс без изменения не строится
const swapCase = async (tag, b, k) => {
  const t = await pickTarget(b, k, tag + ' · ' + k.split('#')[0]);
  if (t === undefined) return null;
  if (!t) { skipped.push('swap: ' + k.split('#')[0] + ' на ' + tag + ' — текущая иконка совпадает со всеми целями замены (SWAP_COMPONENT_ID или preferredValues) — замена не проверена'); return null; }
  return ['swap', tag + ' · ' + k.split('#')[0] + ' → ' + t.name, b, i => i.setProperties({ [k]: t.id }), null];
};
for (const b of bases) {
  const tag = sizeAxis ? sizeAxis + '=' + b.variantProperties[sizeAxis] : 'default';
  for (const k of boolKeys) if (refs(b).has(k)) cases.push(boolCase(tag, b, k));
  const boundBools = boolKeys.filter(k => refs(b).has(k)); // группа — только из свойств со слоем на этой базе
  if (boundBools.length > 1) {
    cases.push(['bool', tag + ' · все булевы вкл', b, i => i.setProperties(Object.fromEntries(boundBools.map(k => [k, true]))), null]);
    cases.push(['bool', tag + ' · все булевы выкл', b, i => i.setProperties(Object.fromEntries(boundBools.map(k => [k, false]))), null]);
  }
  for (const k of swapKeys) if (swapTargets[k] && refs(b).has(k)) { const c = await swapCase(tag, b, k); if (c) cases.push(c); }
  const setLong = async i => {
    const m = Object.fromEntries(textKeys.map(k => [k, LONG_TEXT])); if (textKeys.length) i.setProperties(m);
    for (const e of i.exposedInstances || []) { const ek = Object.keys(e.componentProperties).filter(k => e.componentProperties[k].type === 'TEXT'); if (ek.length) e.setProperties(Object.fromEntries(ek.map(k => [k, LONG_TEXT]))); }
  };
  cases.push(['text', tag + ' · длинный текст', b, setLong, null]);
  cases.push(['width', tag + ' · узкая ' + NARROW_W, b, setLong, NARROW_W]);
  cases.push(['width', tag + ' · широкая ' + WIDE_W, b, null, WIDE_W]);
  cases.push(['width', tag + ' · Fill в ' + WIDE_W, b, setLong, 'FILL']);
}

// bool и swap, чьего слоя нет ни в одной базе: кейс на варианте, где слой есть
for (const [keys, mk, g] of [[boolKeys, boolCase, 'bool'], [swapKeys.filter(k => swapTargets[k]), swapCase, 'swap']]) for (const k of keys) {
  if (bases.some(b => refs(b).has(k))) continue;
  const v = closest(k);
  if (v) { const c = await mk(v.name, v, k); if (c) cases.push(c); } else skipped.push(g + ': ' + k.split('#')[0] + ' — ни один слой не ссылается на свойство (свойство без действия?)');
}

// режимы темы: themeCol и modes выбраны в начале скрипта
if (!themeCol) skipped.push('темы: коллекция с режимом Dark не найдена — один кадр без режима (коллекции из библиотеки не переключаются этим скриптом)');

const runId = RUN_ID || Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const startX = page.children.reduce((m, c) => Math.max(m, c.x + c.width), 0) + 200;
const frames = [];
let x = startX;
for (const mode of modes) {
  const fr = figma.createAutoLayout('VERTICAL', { name: '__TEST_' + runId + '_' + mode.name, itemSpacing: 24 });
  fr.setSharedPluginData('dstest', 'run', runId); // use_figma: только shared pluginData, пространство имён от 3 символов
  fr.paddingLeft = fr.paddingRight = fr.paddingTop = fr.paddingBottom = 32;
  fr.fills = [{ type: 'SOLID', color: /dark|тёмн|темн/i.test(mode.name) ? { r: 0.1, g: 0.1, b: 0.1 } : { r: 0.96, g: 0.96, b: 0.96 } }];
  page.appendChild(fr); fr.x = x; fr.y = 0;
  if (themeCol && mode.modeId) fr.setExplicitVariableModeForCollection(themeCol, mode.modeId);
  const groups = {};
  for (const [g, label, base, setup, width] of cases) {
    if (!groups[g]) {
      const row = figma.createAutoLayout('HORIZONTAL', { name: 'group:' + g, itemSpacing: 24, layoutWrap: 'WRAP', counterAxisSpacing: 24 });
      row.fills = []; fr.appendChild(row); row.resize(1800, row.height); row.primaryAxisSizingMode = 'FIXED'; row.counterAxisSizingMode = 'AUTO';
      groups[g] = row;
    }
    const cell = figma.createAutoLayout('VERTICAL', { name: 'case:' + g + ':' + label, itemSpacing: 8 });
    cell.fills = []; groups[g].appendChild(cell);
    if (labels) { const t = figma.createText(); t.fontName = LABEL_FONT; t.characters = label; t.fontSize = 11; cell.appendChild(t); }
    try {
      const i = base.createInstance();
      await loadFontsOf(i);
      if (width === 'FILL') {
        const box = figma.createAutoLayout('HORIZONTAL', { name: 'fill-box' }); box.fills = []; cell.appendChild(box);
        box.resize(WIDE_W, box.height); box.primaryAxisSizingMode = 'FIXED';
        box.appendChild(i); i.layoutSizingHorizontal = 'FILL';
      } else {
        cell.appendChild(i);
        if (typeof width === 'number') { i.resize(width, i.height); i.layoutSizingHorizontal = 'FIXED'; }
      }
      if (setup) { await setup(i); await loadFontsOf(i); }
    } catch (e) { errors.push(mode.name + ' · ' + g + ' · ' + label + ': ' + String(e.message || e).slice(0, 160)); }
  }
  frames.push({ id: fr.id, name: fr.name, mode: mode.name });
  x += fr.width + 200;
}
return {
  tool: 'ds-test:behaviour', runId, page: { id: page.id, name: page.name, created: createdPage },
  set: set.name, cases: cases.length, frames, createdNodeIds: frames.map(f => f.id).concat(createdPage ? [page.id] : [], leftoverIds),
  skipped, errors,
  leftoverIds,
  next: '10-layout-check.js с TARGET_IDS = id кадров; скриншот каждого кадра крупно; затем 07-cleanup.js с TEST_PAGE_ID = page.id и RUN_ID = ' + runId
    + (leftoverIds.length ? '; временные экземпляры вне кадров не удалились — удалить вручную по id: ' + leftoverIds.join(', ') + ' (07-cleanup их не трогает)' : ''),
};
