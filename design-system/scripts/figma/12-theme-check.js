// ds-test:theme
// 12-theme-check.js · слой «тема по цвету» · только чтение, кадров не создаёт.
// Что делает: для каждого варианта набора (и всего внутри, включая вложенные экземпляры) вычисляет цвет
// каждой SOLID-заливки и рамки в каждом режиме коллекции темы (Light, Dark…) по цепочке alias до значения.
// Ошибки (ok=false):
//   allSame     — у компонента ни один цвет не меняется между режимами: тема не переключает цвет
//                 (типично: Dark заведён alias на тот же примитив, «dark_pending»). Не ошибка, если все
//                 неменяющиеся цвета подпадают под ALLOW_SAME (иконка на акценте, на фото — постоянна по замыслу);
//   unbound     — цвет без переменной: в тёмной теме останется прежним (IGNORE_NAME — где так задумано);
//   themeContrast — текст читается в базовом режиме (первый, Light), а в другом режиме контраст ниже порога:
//                 тема сломала читаемость (типично: text/on-inverse в Dark стал тёмным, а фон-акцент остался ярким).
// Сигналы (проверь глазами):
//   lowContrast — контраст ниже порога уже в базовом режиме: так в источнике? Копия повторяет источник —
//                 запиши в «Отличия» файла компонента или в ПРАВИЛА; своя DS — исправь цвет.
//                 Порог MIN_CONTRAST (крупный текст ≥ 24 или жирный ≥ 18,5 — MIN_CONTRAST_LARGE).
//   same        — переменные коллекции темы, у которых значения во всех режимах равны (бренд, акцент — норма; ALLOW_SAME);
//   noBg        — у текста нет фона среди родителей: сравнение с BG_FALLBACK (или пропуск, если он не задан).
// Фон текста = заливки родителей от варианта вниз, со смешиванием прозрачности. Фон из соседнего слоя под текстом
// (прямоугольник-подложка рядом, не родитель) скрипт не видит — такой случай смотри на скриншоте.
// Итог collection — сколько переменных коллекции темы совпадают во всех режимах («Dark ещё не заполнен»).
const TARGET_IDS = [''];          // наборы или одиночные компоненты; одна страница
const THEME_COLLECTION = '';      // имя коллекции цвета с режимами; '' — единственная локальная коллекция с режимом /dark|тёмн/i
const BG_FALLBACK = '';           // имя переменной фона экрана (например 'bg/primary'): фон, если у текста нет фона среди родителей
const ALLOW_SAME = /^$/;          // переменные, которым можно не меняться между режимами (например /^(accent|brand)\//): не сигнал same и не повод для allSame
const IGNORE_NAME = /^$/;         // слои, где цвет без переменной задуман (например /image|photo|logo/i)
const MIN_CONTRAST = 4.5, MIN_CONTRAST_LARGE = 3;
const MAX_EX = 6;

const cols = await figma.variables.getLocalVariableCollectionsAsync();
const darkCols = cols.filter(c => c.modes.some(m => /dark|тёмн|темн/i.test(m.name)));
if (THEME_COLLECTION && !cols.some(c => c.name === THEME_COLLECTION)) return { tool: 'ds-test:theme', error: 'THEME_COLLECTION не найдена: ' + THEME_COLLECTION + '; локальные коллекции: ' + cols.map(c => c.name).join(' | ') };
if (!THEME_COLLECTION && darkCols.length > 1) return { tool: 'ds-test:theme', error: 'в файле несколько коллекций с режимом Dark — задай THEME_COLLECTION: ' + darkCols.map(c => c.name).join(' | ') };
const themeCol = THEME_COLLECTION ? cols.find(c => c.name === THEME_COLLECTION) : darkCols[0];
if (!themeCol) return { tool: 'ds-test:theme', error: 'нет локальной коллекции с режимом Dark: тема не заведена (коллекции из библиотеки этот скрипт не читает)' };
const modes = themeCol.modes;
if (modes.length < 2) return { tool: 'ds-test:theme', error: 'в коллекции ' + themeCol.name + ' один режим' };

const varCache = {}, colCache = {};
const getVar = async id => { if (!(id in varCache)) { try { varCache[id] = await figma.variables.getVariableByIdAsync(id); } catch (e) { varCache[id] = null; } } return varCache[id]; };
const getCol = async id => { if (!(id in colCache)) { try { colCache[id] = await figma.variables.getVariableCollectionByIdAsync(id); } catch (e) { colCache[id] = null; } } return colCache[id]; };
// значение переменной в режиме темы: своя коллекция темы — выбранный режим, чужая (примитивы) — её режим по умолчанию
async function resolve(id, modeId, depth = 0) {
  const v = await getVar(id);
  if (!v || depth > 10) return null;
  let m = modeId;
  if (v.variableCollectionId !== themeCol.id) { const c = await getCol(v.variableCollectionId); m = c ? c.defaultModeId : null; }
  const val = v.valuesByMode[m] !== undefined ? v.valuesByMode[m] : Object.values(v.valuesByMode)[0];
  if (val && val.type === 'VARIABLE_ALIAS') return resolve(val.id, modeId, depth + 1);
  return val && typeof val.r === 'number' ? { r: val.r, g: val.g, b: val.b, a: val.a === undefined ? 1 : val.a } : null;
}
const hex = c => '#' + [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('') + (c.a < 0.995 ? Math.round(c.a * 100) + '%' : '');
const eq = (a, b) => a && b && ['r', 'g', 'b', 'a'].every(k => Math.abs(a[k] - b[k]) < 0.004);
const over = (top, bottom) => { const a = top.a + bottom.a * (1 - top.a); if (a < 1e-6) return { r: 0, g: 0, b: 0, a: 0 }; const mix = k => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a; return { r: mix('r'), g: mix('g'), b: mix('b'), a }; };
const lum = c => { const f = x => x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };

// цвет SOLID-краски по режимам: { name, byMode: [color|null], bound }
async function paintColors(p) {
  const opacity = p.opacity === undefined ? 1 : p.opacity;
  const bv = p.boundVariables && p.boundVariables.color;
  if (!bv) return { name: hex({ ...p.color, a: opacity }), bound: false, byMode: modes.map(() => ({ ...p.color, a: opacity })) };
  const v = await getVar(bv.id);
  const byMode = [];
  // у привязанной краски Figma пишет alpha переменной в p.opacity — не умножать второй раз, alpha берём из режима
  for (const m of modes) { const c = await resolve(bv.id, m.modeId); byMode.push(c); }
  return { name: v ? v.name : bv.id, bound: true, inTheme: !!v && v.variableCollectionId === themeCol.id, byMode };
}
const solids = n => (Array.isArray(n) ? n : []).filter(p => p.type === 'SOLID' && p.visible !== false);

let fallback = null;
if (BG_FALLBACK) {
  const all = await figma.variables.getLocalVariablesAsync('COLOR');
  const fv = all.find(v => v.name === BG_FALLBACK);
  if (!fv) return { tool: 'ds-test:theme', error: 'BG_FALLBACK не найдена: ' + BG_FALLBACK };
  fallback = [];
  for (const m of modes) fallback.push(await resolve(fv.id, m.modeId));
}

let page = null;
const results = {}, errors = [];
for (const id of TARGET_IDS) {
  const root = id ? await figma.getNodeByIdAsync(id) : null;
  if (!root || (root.type !== 'COMPONENT_SET' && root.type !== 'COMPONENT')) { errors.push('узел ' + id + ' не набор и не компонент'); continue; }
  let p = root; while (p && p.type !== 'PAGE') p = p.parent;
  if (!page) { page = p; await figma.setCurrentPageAsync(page); }
  else if (p !== page) { errors.push(root.name + ': другая страница, запусти отдельным вызовом'); continue; }
  const variants = root.type === 'COMPONENT_SET' ? root.children.filter(c => c.type === 'COMPONENT') : [root];
  const same = new Map(), unbound = [], lowContrast = [], themeContrast = [], noBg = [];
  let colors = 0, changing = 0, sameAllowed = 0;
  for (const v of variants) {
    // обход с фоном: bgByMode — фон под узлом в каждом режиме
    const stack = [[v, modes.map((_, i) => fallback ? fallback[i] : null), v.name]];
    while (stack.length) {
      const [n, bgIn, path] = stack.pop();
      if (n.visible === false) continue;
      let bg = bgIn;
      const fills = 'fills' in n ? solids(n.fills) : [], strokes = 'strokes' in n ? solids(n.strokes) : [];
      const fillCols = [];
      for (const pnt of [...fills, ...strokes]) {
        const pc = await paintColors(pnt);
        colors++;
        if (!pc.bound) { if (!IGNORE_NAME.test(n.name)) unbound.push(path + ' ' + pc.name); }
        else if (pc.byMode.every(c => eq(c, pc.byMode[0]))) { if (ALLOW_SAME.test(pc.name)) sameAllowed++; else if (pc.inTheme) same.set(pc.name, (same.get(pc.name) || 0) + 1); }
        else changing++;
        if (fills.includes(pnt)) fillCols.push(pc);
      }
      if (n.type === 'TEXT') {
        const tc = fillCols[0];
        if (tc) {
          const large = n.fontSize !== figma.mixed && (n.fontSize >= 24 || (n.fontSize >= 18.5 && n.fontName !== figma.mixed && /bold|semi|black|heavy/i.test(n.fontName.style)));
          const need = large ? MIN_CONTRAST_LARGE : MIN_CONTRAST;
          const rs = modes.map((m, i) => {
            const b = bg[i];
            if (!b || !tc.byMode[i]) return null;
            const opaqueBg = over(b, { r: 1, g: 1, b: 1, a: 1 }); // прозрачный фон без BG_FALLBACK — на белом
            return { r: ratio(over(tc.byMode[i], opaqueBg), opaqueBg), txt: hex(tc.byMode[i]), bg: hex(opaqueBg) };
          });
          if (!rs[0]) noBg.push(path);
          const line = (i, x) => modes[i].name + ': ' + path + ' ' + x.r.toFixed(2) + ' < ' + need + ' (' + tc.name + ' ' + x.txt + ' на ' + x.bg + ')';
          if (rs[0] && rs[0].r < need) lowContrast.push(line(0, rs[0]));
          rs.forEach((x, i) => { if (i > 0 && x && x.r < need && (!rs[0] || rs[0].r >= need)) themeContrast.push(line(i, x)); });
        }
        continue;
      }
      // фон для детей: заливки этого узла поверх входящего фона
      if (fillCols.length) bg = bg.map((b, i) => fillCols.reduce((acc, pc) => pc.byMode[i] ? (acc ? over(pc.byMode[i], acc) : pc.byMode[i]) : acc, b));
      if ('children' in n) for (const c of n.children) stack.push([c, bg, path + ' > ' + c.name]);
    }
  }
  // allSame — только если среди неменяющихся цветов есть не разрешённые ALLOW_SAME
  const allSame = colors > 0 && changing === 0 && !unbound.length && sameAllowed < colors;
  const ex = a => a.slice(0, MAX_EX);
  results[root.id] = { name: root.name, variants: variants.length, colors, changing, sameAllowed,
    allSame, unbound: { n: unbound.length, ex: ex(unbound) }, themeContrast: { n: themeContrast.length, ex: ex(themeContrast) },
    lowContrast: { n: lowContrast.length, ex: ex(lowContrast) },
    same: [...same.entries()].map(([k, c]) => k + ' ×' + c).slice(0, 20), noBg: { n: noBg.length, ex: ex(noBg) },
    ok: !allSame && unbound.length === 0 && themeContrast.length === 0 };
}
// коллекция темы целиком: сколько переменных не различаются между режимами
const vars = (await Promise.all(themeCol.variableIds.map(getVar))).filter(Boolean);
let collSame = 0;
for (const v of vars) {
  const vals = [];
  for (const m of modes) vals.push(await resolve(v.id, m.modeId));
  if (vals.every(c => eq(c, vals[0]))) collSame++;
}
const ok = errors.length === 0 && Object.values(results).every(r => r.ok);
return { tool: 'ds-test:theme', page: page ? page.name : null, collection: themeCol.name, modes: modes.map(m => m.name),
  collectionSame: collSame + ' из ' + vars.length + ' переменных одинаковы во всех режимах', results, errors, ok };
