// ds-test:audit
// 01-audit.js · слой «список против списка» (снять контракт источника или результата) · только чтение.
// Что делает: по странице узла NODE_ID — список наборов и одиночных компонентов вне набора (id, имя, kind,
// число вариантов, оси и свойства) и,
// если задан DUMP_VARIANTS, дерево выбранных вариантов: слои, auto-layout (gap, padding), размеры, радиус,
// заливки и рамки (имя переменной или #hex), текст (размер, шрифт), вложенные экземпляры, ссылки на свойства.
// Используй до сборки (контракт источника в Figma) и после (сверка с файлом компонента).
const NODE_ID = '';        // любой узел на нужной странице (из ссылки: 1555-62518 → '1555:62518')
const NAME_FILTER = /.*/;  // какие наборы и одиночные компоненты перечислять
const DUMP_VARIANTS = [];  // [{set:'id набора', variant:'Size=L, Type=Primary'}] — 1–2 варианта на набор; одиночный компонент — {set:'id компонента'}
const MAX_DEPTH = 4;

const n = NODE_ID ? await figma.getNodeByIdAsync(NODE_ID) : null;
if (!n) return { tool: 'ds-test:audit', error: 'NODE_ID не найден: ' + NODE_ID };
let page = n; while (page.type !== 'PAGE') page = page.parent;
await figma.setCurrentPageAsync(page);
const vcache = {};
const nameOf = async id => { if (!(id in vcache)) { try { const v = await figma.variables.getVariableByIdAsync(id); vcache[id] = v ? v.name : id; } catch (e) { vcache[id] = id; } } return vcache[id]; };
const hex = c => '#' + [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
const pk = async p => p.type === 'SOLID' ? (p.boundVariables && p.boundVariables.color ? await nameOf(p.boundVariables.color.id) : hex(p.color)) : p.type;
async function dump(x, d = 0) {
  const o = { n: x.name, t: x.type };
  if (x.type === 'INSTANCE') { const m = await x.getMainComponentAsync(); o.mc = m ? (m.parent && m.parent.type === 'COMPONENT_SET' ? m.parent.name + ' / ' : '') + m.name : null; }
  if ('layoutMode' in x && x.layoutMode !== 'NONE') o.l = [x.layoutMode, 'gap ' + x.itemSpacing, 'pad ' + [x.paddingTop, x.paddingRight, x.paddingBottom, x.paddingLeft].join(','), 'w ' + x.layoutSizingHorizontal, 'h ' + x.layoutSizingVertical].join(' ');
  o.s = Math.round(x.width) + 'x' + Math.round(x.height);
  if (x.visible === false) o.hidden = 1;
  if ('cornerRadius' in x && x.cornerRadius) o.r = x.cornerRadius === figma.mixed ? 'mixed' : x.cornerRadius;
  if ('fills' in x && Array.isArray(x.fills) && x.fills.length) o.f = await Promise.all(x.fills.map(pk));
  if ('strokes' in x && Array.isArray(x.strokes) && x.strokes.length) o.st = (await Promise.all(x.strokes.map(pk))).join() + ' w' + (typeof x.strokeWeight === 'number' ? x.strokeWeight : 'mixed');
  if (x.type === 'TEXT') { o.ch = x.characters.slice(0, 40); o.fs = x.fontSize === figma.mixed ? 'mixed' : x.fontSize; o.fn = x.fontName === figma.mixed ? 'mixed' : x.fontName.family + ' ' + x.fontName.style; }
  if (x.componentPropertyReferences && Object.keys(x.componentPropertyReferences).length) o.ref = x.componentPropertyReferences;
  if ('children' in x && x.type !== 'INSTANCE' && d < MAX_DEPTH) o.c = await Promise.all(x.children.map(c => dump(c, d + 1)));
  return o;
}
const sets = page.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })
  .filter(s => (s.type === 'COMPONENT_SET' || !s.parent || s.parent.type !== 'COMPONENT_SET') && NAME_FILTER.test(s.name)).map(s => s.id);
const list = [];
for (const id of sets) {
  const s = await figma.getNodeByIdAsync(id);
  const isSet = s.type === 'COMPONENT_SET';
  list.push({ id: s.id, name: s.name, kind: isSet ? 'set' : 'component', count: isSet ? s.children.length : 1,
    defs: Object.fromEntries(Object.entries(s.componentPropertyDefinitions).map(([k, v]) => [k.split('#')[0], v.type === 'VARIANT' ? v.variantOptions.join('|') : v.type + ':' + String(v.defaultValue).slice(0, 20)])) });
}
const dumps = [];
for (const d of DUMP_VARIANTS) {
  const s = await figma.getNodeByIdAsync(d.set);
  const v = s && s.type === 'COMPONENT_SET' ? s.children.find(c => c.name === d.variant) : s && s.type === 'COMPONENT' ? s : null;
  dumps.push(v ? await dump(v) : { error: 'нет варианта ' + (d.variant || '') + ' в ' + d.set });
}
const out = { tool: 'ds-test:audit', page: page.name, sets: list, dumps };
const bytes = JSON.stringify(out).length;
return bytes > 45000 ? { tool: 'ds-test:audit', error: 'ответ ' + bytes + ' байт: сузь NAME_FILTER или DUMP_VARIANTS', setCount: list.length } : out;
