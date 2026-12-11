// ds-test:lint
// 06-lint.js · слой «линтер» · только чтение.
// Что делает: по каждому варианту набора ищет значения без переменных и стилей:
//   unboundFill / unboundStroke — SOLID-заливка или рамка без переменной цвета (тёмная тема не переключится);
//   staleColor — привязка есть, а нарисован другой цвет (симптом: токен рисуется чёрным, кэш);
//   unboundRadius / unboundPad / unboundGap — радиус, padding, gap auto-layout числом без переменной;
//   textNoStyle / textWrongStyle — текст без стиля или стиль вне ALLOWED_TEXT_STYLES;
//   effectNoStyle — тень или размытие без стиля эффекта (сигнал).
// Вложенные экземпляры других компонентов не проверяются (у них свой линт), кроме заливок самих экземпляров.
// Цель — набор, компонент, а также секция, кадр или группа (страницы основы: цвета, типографика, служебные кадры) — тогда проверяется всё внутри.
// Все цели одного вызова должны лежать на одной странице. Ожидание: во всех n ноль.
// sets — по id цели (набор и секция с одним именем не затирают друг друга); имя — в поле name.
const SET_IDS = ['']; // id целей: COMPONENT_SET, COMPONENT, SECTION, FRAME или GROUP; одна страница
const ALLOWED_TEXT_STYLES = /.*/; // регулярка имён стилей текста продукта, например /^(Label & Button|Caption)\//
const MAX_EX = 5;                 // примеров на нарушение

const rgbEq = (a, b) => Math.abs(a.r - b.r) < 0.01 && Math.abs(a.g - b.g) < 0.01 && Math.abs(a.b - b.b) < 0.01;
const varCache = {};
const getVar = async id => { if (!(id in varCache)) { try { varCache[id] = await figma.variables.getVariableByIdAsync(id); } catch (e) { varCache[id] = null; } } return varCache[id]; };
const styleCache = {};
const getStyle = async id => { if (!(id in styleCache)) { try { styleCache[id] = await figma.getStyleByIdAsync(id); } catch (e) { styleCache[id] = null; } } return styleCache[id]; };

let page = null;
const res = {}, errors = [];
for (const id of SET_IDS) {
  const node = id ? await figma.getNodeByIdAsync(id) : null;
  const TYPES = ['COMPONENT_SET', 'COMPONENT', 'SECTION', 'FRAME', 'GROUP'];
  if (!node || !TYPES.includes(node.type)) { errors.push('узел ' + id + ' (' + (node ? node.type : 'нет') + ') — не набор, компонент, секция, кадр или группа'); continue; }
  let p = node; while (p && p.type !== 'PAGE') p = p.parent;
  if (!page) { page = p; await figma.setCurrentPageAsync(page); }
  else if (p !== page) { errors.push(node.name + ': другая страница, запусти отдельным вызовом'); continue; }
  const variants = node.type === 'COMPONENT_SET' ? node.children.filter(c => c.type === 'COMPONENT') : [node];
  const L = { unboundFill: [], unboundStroke: [], staleColor: [], unboundRadius: [], unboundPad: [], unboundGap: [], textNoStyle: [], textWrongStyle: [], effectNoStyle: [] };
  const strokeWeights = {}, widths = {};
  for (const v of variants) {
    widths[Math.round(v.width)] = (widths[Math.round(v.width)] || 0) + 1;
    for (const x of [v, ...v.findAll(() => true)]) {
      if (x.visible === false) continue;
      let inInst = false; for (let q = x.parent; q && q !== v; q = q.parent) if (q.type === 'INSTANCE') { inInst = true; break; }
      if (inInst) continue;
      const where = v.name + ' > ' + x.name;
      // цвета
      for (const [k, arr] of [['unboundFill', x.fills], ['unboundStroke', x.strokes]]) {
        if (!Array.isArray(arr)) continue;
        for (const pt of arr) {
          if (pt.type !== 'SOLID' || pt.visible === false) continue;
          const b = pt.boundVariables && pt.boundVariables.color;
          if (!b) { L[k].push(where); continue; }
          const vr = await getVar(b.id);
          if (vr) { let rc = null; try { rc = vr.resolveForConsumer(x).value; } catch (e) {} if (rc && rc.r !== undefined && !rgbEq(rc, pt.color)) L.staleColor.push(where + ' ' + vr.name); }
        }
      }
      if (x.type === 'INSTANCE') continue; // внутренности экземпляра — линт его компонента
      const bv = x.boundVariables || {};
      if (x.type === 'FRAME' || x.type === 'COMPONENT') {
        const corners = ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];
        if (corners.some(c => typeof x[c] === 'number' && x[c] > 0 && !bv[c])) L.unboundRadius.push(where);
        if (x.layoutMode && x.layoutMode !== 'NONE') {
          const pads = ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'];
          if (pads.some(k => x[k] > 0 && !bv[k])) L.unboundPad.push(where);
          if (x.primaryAxisAlignItems !== 'SPACE_BETWEEN' && x.children.length > 1 && x.itemSpacing !== 0 && !bv.itemSpacing) L.unboundGap.push(where + ' gap ' + x.itemSpacing);
        }
        if (Array.isArray(x.strokes) && x.strokes.length) { const w = typeof x.strokeWeight === 'number' ? x.strokeWeight : 'mixed'; strokeWeights[w] = (strokeWeights[w] || 0) + 1; }
      }
      if (Array.isArray(x.effects) && x.effects.some(e => e.visible !== false) && !x.effectStyleId) L.effectNoStyle.push(where);
      if (x.type === 'TEXT') {
        if (x.textStyleId === figma.mixed) { L.textWrongStyle.push(where + ' (смешанные стили)'); continue; }
        if (!x.textStyleId) { L.textNoStyle.push(where); continue; }
        const s = await getStyle(x.textStyleId);
        if (s && !ALLOWED_TEXT_STYLES.test(s.name)) L.textWrongStyle.push(where + ' ' + s.name);
      }
    }
  }
  const out = { id: node.id, name: node.name, type: node.type, variants: variants.length, distinctWidths: Object.keys(widths).length, strokeWeights };
  let total = 0;
  for (const k of Object.keys(L)) { out[k] = { n: L[k].length, ex: L[k].slice(0, MAX_EX) }; if (k !== 'effectNoStyle') total += L[k].length; }
  out.ok = total === 0;
  res[node.id] = out;
}
return { tool: 'ds-test:lint', page: page ? page.name : null, sets: res, errors, ok: errors.length === 0 && Object.values(res).every(r => r.ok) };
