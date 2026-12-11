// ds-test:layout
// 10-layout-check.js · слой «раскладка / сломанные отступы» · только чтение.
// Что делает: ищет сломанную раскладку в каждом варианте набора и в каждом экземпляре тестовых кадров 07.
// Ошибки (ok=false):
//   outOfBounds  — дочерний слой выходит за рамку родителя (родитель не обрезает);
//   clipped      — дочерний слой обрезан рамкой родителя (clipsContent);
//   overlap      — соседи в auto-layout налезают друг на друга;
//   textClipped  — текст ниже одной строки по высоте (строка срезана);
//   collapsed    — видимый слой схлопнут (ширина или высота ≈ 0);
//   inconsistent — разные gap / padding / высота у однотипных вариантов (одно сочетание значений осей SIZE_AXIS);
// Сигналы (проверь глазами, не всегда ошибка):
//   asymPadding  — padding слева ≠ справа или сверху ≠ снизу;
//   absoluteInAL — слой с layoutPositioning ABSOLUTE внутри auto-layout;
//   negativeGap  — отрицательный gap (наложение задумано?);
//   textTruncated — у текста многоточие и текст, по грубой оценке, длиннее ширины (обрезка видна на экране).
// TARGET_IDS: наборы, одиночные компоненты или кадры __TEST_* из 07. Все цели — на одной странице.
// results — по id цели (у кадров 07 разных наборов имена совпадают), имя — в поле name.
const TARGET_IDS = [''];
const SIZE_AXIS = /^(size|размер)$/i;   // оси геометрии: все оси-варианты, чьё имя совпало; варианты с одним сочетанием их значений должны совпадать по отступам.
                                        // Геометрию задают две оси (Размер × Форма) — /^(размер|форма)$/i. Ни одна не совпала — сравниваются все варианты набора.
const IGNORE_NAME = /^$/;               // слои, где обрезка задумана (например /image|photo|mask/i)
const TOL = 0.5;                        // допуск в px
const MAX_EX = 5;                       // примеров на нарушение
const MAX_NODES = 20000;                // предохранитель обхода

const box = n => n.absoluteBoundingBox;
const isAL = n => n && 'layoutMode' in n && (n.layoutMode === 'HORIZONTAL' || n.layoutMode === 'VERTICAL');
const lineH = t => {
  if (t.lineHeight === figma.mixed || t.fontSize === figma.mixed) return null;
  if (t.lineHeight.unit === 'PIXELS') return t.lineHeight.value;
  if (t.lineHeight.unit === 'PERCENT') return t.fontSize * t.lineHeight.value / 100;
  return t.fontSize * 1.2;
};
const inter = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const KEYS = ['outOfBounds', 'clipped', 'overlap', 'textClipped', 'collapsed', 'inconsistent', 'asymPadding', 'absoluteInAL', 'negativeGap', 'textTruncated'];
const HARD = ['outOfBounds', 'clipped', 'overlap', 'textClipped', 'collapsed', 'inconsistent'];
let visited = 0;

function checkUnit(unit, label, L) {
  const stack = [unit];
  while (stack.length) {
    const x = stack.pop();
    if (++visited > MAX_NODES) return;
    if (x.visible === false) continue;
    const where = label + ' > ' + x.name;
    const b = box(x);
    if (b && x !== unit && x.type !== 'GROUP' && x.type !== 'BOOLEAN_OPERATION' && (b.width < TOL || b.height < TOL) && x.type !== 'LINE' && x.type !== 'VECTOR') L.collapsed.push(where + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
    if (x.type === 'TEXT' && b) {
      const lh = lineH(x);
      if (lh && x.textAutoResize !== 'WIDTH_AND_HEIGHT' && b.height + TOL < lh) L.textClipped.push(where + ' h' + Math.round(b.height) + ' < строка ' + Math.round(lh));
      if (x.textTruncation === 'ENDING' && x.textAutoResize !== 'WIDTH_AND_HEIGHT' && x.characters.length > 0) {
        const one = lh && b.height < lh * 1.5;
        const need = x.fontSize !== figma.mixed ? x.characters.length * x.fontSize * 0.45 : 0; // грубая оценка ширины строки
        if (one && need > b.width + TOL) L.textTruncated.push(where + ' многоточие, ширина ' + Math.round(b.width));
      }
    }
    if (!('children' in x) || x.type === 'BOOLEAN_OPERATION' || x.type === 'VECTOR') continue;
    const kids = x.children.filter(c => c.visible !== false);
    if (isAL(x)) {
      if (x.layoutMode === 'HORIZONTAL' && Math.abs(x.paddingLeft - x.paddingRight) > TOL) L.asymPadding.push(where + ' L' + x.paddingLeft + '/R' + x.paddingRight);
      else if (x.layoutMode === 'VERTICAL' && Math.abs(x.paddingTop - x.paddingBottom) > TOL) L.asymPadding.push(where + ' T' + x.paddingTop + '/B' + x.paddingBottom);
      if (x.itemSpacing < 0) L.negativeGap.push(where + ' gap ' + x.itemSpacing);
      const flow = kids.filter(c => c.layoutPositioning !== 'ABSOLUTE');
      for (const c of kids) if (c.layoutPositioning === 'ABSOLUTE') L.absoluteInAL.push(where + ' > ' + c.name);
      if (x.itemSpacing >= 0 && x.layoutWrap !== 'WRAP') {
        for (let i = 1; i < flow.length; i++) {
          const a = box(flow[i - 1]), c = box(flow[i]);
          if (a && c && inter(a, c) > TOL * TOL * 4) L.overlap.push(where + ': ' + flow[i - 1].name + ' ∩ ' + flow[i].name);
        }
      }
    }
    if (b && x.type !== 'GROUP' && !IGNORE_NAME.test(x.name)) {
      for (const c of kids) {
        const cb = box(c);
        if (!cb || IGNORE_NAME.test(c.name) || c.type === 'LINE') continue;
        const out = cb.x < b.x - TOL || cb.y < b.y - TOL || cb.x + cb.width > b.x + b.width + TOL || cb.y + cb.height > b.y + b.height + TOL;
        if (out) L[x.clipsContent ? 'clipped' : 'outOfBounds'].push(where + ' > ' + c.name);
      }
    }
    for (const c of kids) stack.push(c);
  }
}

function layoutTuple(n) {
  const parts = [Math.round(n.height)];
  const add = (f, label) => parts.push(label + ':' + (isAL(f) ? [f.itemSpacing, f.paddingTop, f.paddingRight, f.paddingBottom, f.paddingLeft].join(',') : '-'));
  add(n, 'root'); // имя варианта не входит в сравнение — только высота и отступы
  if ('children' in n) for (const c of n.children) if (c.visible !== false && isAL(c)) add(c, c.name);
  return parts.join(' | ');
}

let page = null;
const results = {}, errors = [];
for (const id of TARGET_IDS) {
  const root = id ? await figma.getNodeByIdAsync(id) : null;
  if (!root || !('type' in root) || root.type === 'PAGE' || root.type === 'DOCUMENT') { errors.push('узел ' + id + ' не найден'); continue; }
  let p = root; while (p && p.type !== 'PAGE') p = p.parent;
  if (!page) { page = p; await figma.setCurrentPageAsync(page); }
  else if (p !== page) { errors.push(root.name + ': другая страница, запусти отдельным вызовом'); continue; }
  const L = Object.fromEntries(KEYS.map(k => [k, []]));
  let units = [];
  if (root.type === 'COMPONENT_SET') units = root.children.filter(c => c.type === 'COMPONENT').map(v => [v, v.name]);
  else if (/^__TEST_/.test(root.name)) units = root.findAllWithCriteria({ types: ['INSTANCE'] })
    .filter(n => { for (let q = n.parent; q && q !== root; q = q.parent) if (q.type === 'INSTANCE') return false; return true; })
    .map(n => [n, root.name + ' / ' + (n.parent ? n.parent.name : '') + ' / ' + n.name]);
  else units = [[root, root.name]];
  for (const [u, label] of units) checkUnit(u, label, L);
  if (root.type === 'COMPONENT_SET') {
    const axes = Object.keys(root.componentPropertyDefinitions).filter(k => root.componentPropertyDefinitions[k].type === 'VARIANT' && SIZE_AXIS.test(k));
    const groups = {};
    for (const v of root.children.filter(c => c.type === 'COMPONENT')) {
      const g = axes.length && v.variantProperties ? axes.map(a => a + '=' + v.variantProperties[a]).join(', ') : 'набор';
      const t = layoutTuple(v);
      ((groups[g] = groups[g] || {})[t] = groups[g][t] || []).push(v.name);
    }
    for (const [g, tuples] of Object.entries(groups)) {
      const keys = Object.keys(tuples);
      if (keys.length > 1) L.inconsistent.push(g + ': ' + keys.length + ' вида — ' + keys.map(k => k + ' ×' + tuples[k].length + ' (напр. ' + tuples[k][0] + ')').join(' ‖ ').slice(0, 600));
    }
  }
  const counts = {}, ex = {};
  for (const k of KEYS) { counts[k] = L[k].length; if (L[k].length) ex[k] = L[k].slice(0, MAX_EX); }
  results[root.id] = { name: root.name, type: root.type, units: units.length, counts, ex, ok: HARD.every(k => L[k].length === 0) };
}
const ok = errors.length === 0 && Object.values(results).every(r => r.ok);
return { tool: 'ds-test:layout', page: page ? page.name : null, visited, truncated: visited > MAX_NODES, results, errors, ok };
