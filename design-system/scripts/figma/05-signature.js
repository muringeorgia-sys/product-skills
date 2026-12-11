// ds-test:signature
// 05-signature.js · слой «сигнатура» · только чтение.
// Что делает: для каждого набора (COMPONENT_SET или одиночного COMPONENT) снимает контракт —
// оси и значения, свойства (тип, значение по умолчанию), размеры вариантов, группы вариантов
// с одинаковым деревом (заливка, рамка, радиус, текст, вложенные экземпляры, скрытые слои) и хэш.
// Векторы — с заливкой и рамкой. Вложенный экземпляр — имя его компонента и переопределения внутри него
// (заливка, рамка, видимость, текст, прозрачность слоёв): перекраска слоя во вложенной иконке меняет хэш, правка самого
// вложенного компонента — нет (у него своя сигнатура). sigVersion 2: хэши версии 1 с ними не сравнивай — сними базу заново.
// Вывод сохрани в файл и сведи: `node ~/.claude/skills/design-system/scripts/ds_docs.mjs sig <папка DS> <файл>` — ключ = id компонента
// из реестра (имя файла components/<id>.md); неверный ключ sig исправит по узлу Figma. Руками в figma/signatures.json не пиши.
// Сверка «до / после»: хэш изменился → смотри `defs` и `groups`; пропало свойство или значение оси = breaking.
// Лимит ответа ≈ 48 КБ: 1–3 набора за вызов; большие наборы — WITH_GROUPS=false или SIZE_FILTER.
const SET_IDS = { /* 'button': '123:456' — ключ = id компонента в реестре DS */ };
const WITH_GROUPS = true;   // false — только оси, свойства, размеры, хэш
const SIZE_FILTER = null;   // подстрока имени варианта для групп, например 'Size=L'; null — все
const MAX_DEPTH = 5;        // глубина обхода дерева варианта
const SIG_VERSION = 2;      // 2 — векторы с заливкой, переопределения во вложенных экземплярах

const cache = {};
const vn = async id => { if (!(id in cache)) { let v = null; try { v = await figma.variables.getVariableByIdAsync(id); } catch (e) {} cache[id] = v ? v.name : id; } return cache[id]; };
const hex = c => [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
const pk = async p => {
  if (!p) return '-';
  if (p.type !== 'SOLID') return p.type;
  const b = p.boundVariables && p.boundVariables.color;
  return (b ? await vn(b.id) : '#' + hex(p.color) + '(UNBOUND)') + (p.opacity !== undefined && p.opacity < 1 ? '@' + p.opacity.toFixed(2) : '');
};
const OV_FIELDS = ['fills', 'strokes', 'visible', 'opacity', 'characters'];
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

async function sig(v) {
  const lines = [];
  const rec = async (x, path, d) => {
    if (x.visible === false) { lines.push(path + '=HID'); return; }
    const parts = [];
    const vec = x.type === 'VECTOR' || x.type === 'BOOLEAN_OPERATION';
    if (x.type !== 'INSTANCE' && Array.isArray(x.fills) && x.fills.length) parts.push('F:' + (await Promise.all(x.fills.map(pk))).join('+'));
    if (Array.isArray(x.strokes) && x.strokes.length) parts.push('S:' + (await Promise.all(x.strokes.map(pk))).join('+') + 'w' + (typeof x.strokeWeight === 'number' ? x.strokeWeight : 'm'));
    if (typeof x.cornerRadius === 'number' && x.cornerRadius) parts.push('r' + x.cornerRadius);
    if ('layoutMode' in x && x.layoutMode && x.layoutMode !== 'NONE') parts.push('L' + x.layoutMode[0] + x.itemSpacing + '/' + [x.paddingTop, x.paddingRight, x.paddingBottom, x.paddingLeft].join(','));
    if (x.type === 'TEXT') parts.push((x.fontSize === figma.mixed ? 'mixed' : String(x.fontSize)) + ' "' + x.characters.slice(0, 12) + '"');
    if (x.type === 'INSTANCE') {
      const m = await x.getMainComponentAsync(); parts.push('[' + (m ? (m.parent && m.parent.type === 'COMPONENT_SET' ? m.parent.name : m.name) : '?').slice(0, 30) + ']');
      // переопределения внутри экземпляра: что именно перекрашено, скрыто, переписано
      const ov = [];
      for (const o of x.overrides || []) {
        const fl = o.overriddenFields.filter(k => OV_FIELDS.includes(k));
        if (!fl.length) continue;
        const n = await figma.getNodeByIdAsync(o.id);
        if (!n) continue;
        const d = [];
        if (fl.includes('fills') && Array.isArray(n.fills)) d.push('F:' + (await Promise.all(n.fills.map(pk))).join('+'));
        if (fl.includes('strokes') && Array.isArray(n.strokes)) d.push('S:' + (await Promise.all(n.strokes.map(pk))).join('+'));
        if (fl.includes('visible')) d.push(n.visible ? 'vis' : 'HID');
        if (fl.includes('opacity')) d.push('o' + Math.round(n.opacity * 100));
        if (fl.includes('characters') && n.type === 'TEXT') d.push('"' + n.characters.slice(0, 12) + '"');
        if (d.length) ov.push((n === x ? '.' : n.name.slice(0, 12)) + ':' + d.join(' '));
      }
      if (ov.length) parts.push('{' + ov.sort().join('; ') + '}');
    }
    if (parts.length) lines.push(path + '=' + parts.join(' '));
    if ('children' in x && !vec && x.type !== 'INSTANCE' && d < MAX_DEPTH) for (const c of x.children) await rec(c, path + '>' + c.name.slice(0, 16), d + 1);
  };
  await rec(v, '', 0);
  return lines.join('\n');
}

const sets = {}, errors = [];
for (const [key, id] of Object.entries(SET_IDS)) {
  const node = await figma.getNodeByIdAsync(id);
  if (!node || (node.type !== 'COMPONENT_SET' && node.type !== 'COMPONENT')) { errors.push(key + ': узел ' + id + ' не набор и не компонент'); continue; }
  const owner = node.type === 'COMPONENT' && node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node;
  const variants = owner.type === 'COMPONENT_SET' ? owner.children.filter(c => c.type === 'COMPONENT') : [owner];
  const axes = {}, props = [];
  for (const [n, d] of Object.entries(owner.componentPropertyDefinitions)) {
    if (d.type === 'VARIANT') axes[n] = d.variantOptions;
    else props.push({ name: n.split('#')[0], type: d.type, default: String(d.defaultValue).slice(0, 40) });
  }
  const sizes = {};
  for (const v of variants) { const s = Math.round(v.width) + 'x' + Math.round(v.height); sizes[s] = (sizes[s] || 0) + 1; }
  const groupsMap = {}, allSigs = new Set();
  for (const v of variants) {
    const s = await sig(v); allSigs.add(s); // хэш — по всем вариантам, не зависит от SIZE_FILTER
    if (SIZE_FILTER && !v.name.includes(SIZE_FILTER)) continue;
    (groupsMap[s] = groupsMap[s] || []).push(v.name);
  }
  const groups = Object.entries(groupsMap).map(([s, vs]) => ({ variants: vs.slice(0, 6).join(' / ') + (vs.length > 6 ? ' +' + (vs.length - 6) : ''), n: vs.length, sig: s }));
  const out = {
    figmaId: owner.id, name: owner.name, type: owner.type, key: owner.key || null, sigVersion: SIG_VERSION,
    variantCount: variants.length, axes, props, sizes,
    defaultVariant: owner.type === 'COMPONENT_SET' && owner.defaultVariant ? owner.defaultVariant.name : null,
    hash: hash(JSON.stringify([axes, props, [...allSigs].sort()])),
  };
  if (WITH_GROUPS) out.groups = groups;
  sets[key] = out;
}
const res = { tool: 'ds-test:signature', date: new Date().toISOString().slice(0, 10), fileKey: figma.fileKey || null, sets, errors };
const bytes = JSON.stringify(res).length;
if (bytes > 45000) return { tool: 'ds-test:signature', error: 'ответ ' + bytes + ' байт > 45 000: меньше наборов, WITH_GROUPS=false или SIZE_FILTER', keys: Object.keys(sets) };
return res;
