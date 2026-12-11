// ds-test:hygiene
// 08-page-hygiene.js · слой «гигиена страницы» · только чтение (ничего не красит и не двигает).
// Что делает: проверяет страницу компонента целиком:
//   sectionOverlap — секции верхнего уровня пересекаются;
//   headerGap      — от низа шапки до верха ближайшей секции под ней меньше MIN_HEADER_GAP px (подпись секции налезает на шапку);
//   setOutside     — набор (COMPONENT_SET / COMPONENT) не помещается в свою секцию;
//   setOverlap     — наборы в одной секции налезают друг на друга;
//   sectionSlack   — секция больше содержимого больше чем на MAX_SLACK px (не подогнана) — сигнал;
//   strayTests     — на странице остались кадры __TEST_*;
//   noDescription  — у набора пустой description;
//   outsideSections — на холсте вне секций лежит что-то кроме секций (россыпь экземпляров, шапка вне секции);
//   foundationComponents — на странице основы (FOUNDATION_PAGE: цвета, типографика, токены) есть компоненты;
//   pageBg         — фон страницы (для сверки с правилами DS продукта; сравнение, если задан PAGE_BG).
const PAGE_ID = '';
const HEADER_NAME = /header|шапка|\.meta/i; // как называется шапка страницы в DS продукта
const MIN_HEADER_GAP = 100;                 // px, правило House; поменяй под правила DS продукта
const MAX_SLACK = 400;                      // px запаса внутри секции, после которого секция «не подогнана»
const PAGE_BG = null;                       // например '2c2c2c'; null — только показать
const FOUNDATION_PAGE = /colou?rs?|typograph|radius|spacing|tokens?|foundation|основ|цвет|типограф|токен/i; // имя страницы основы
const ALLOW_OUTSIDE = /^$/;                 // что можно держать вне секций (например обложку /^cover$/i)
const MAX_EX = 5;

const page = PAGE_ID ? await figma.getNodeByIdAsync(PAGE_ID) : null;
if (!page || page.type !== 'PAGE') return { tool: 'ds-test:hygiene', error: 'PAGE_ID не страница: ' + PAGE_ID };
await figma.setCurrentPageAsync(page);
const hex = c => [c.r, c.g, c.b].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
const B = n => n.absoluteBoundingBox || { x: n.x, y: n.y, width: n.width, height: n.height };
const inter = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
const inside = (c, p) => c.x >= p.x - 0.5 && c.y >= p.y - 0.5 && c.x + c.width <= p.x + p.width + 0.5 && c.y + c.height <= p.y + p.height + 0.5;

const R = { sectionOverlap: [], headerGap: [], setOutside: [], setOverlap: [], sectionSlack: [], strayTests: [], noDescription: [], outsideSections: [], foundationComponents: [] };
const top = page.children.filter(n => n.visible !== false);
const sections = top.filter(n => n.type === 'SECTION');
for (let i = 0; i < sections.length; i++) for (let j = i + 1; j < sections.length; j++)
  if (inter(B(sections[i]), B(sections[j]))) R.sectionOverlap.push(sections[i].name + ' ∩ ' + sections[j].name);

const headers = page.findAll(n => n.visible !== false && HEADER_NAME.test(n.name) && n.type !== 'TEXT' && (n.parent === page || n.parent.type === 'SECTION'));
for (const h of headers) {
  const hb = B(h);
  const siblings = (h.parent === page ? sections : h.parent.children.filter(n => n.type === 'SECTION'));
  const below = siblings.filter(s => s !== h && B(s).y >= hb.y + hb.height - 0.5 && Math.min(B(s).x + B(s).width, hb.x + hb.width) > Math.max(B(s).x, hb.x));
  if (!below.length) continue;
  const near = below.reduce((m, s) => (B(s).y < B(m).y ? s : m));
  const gap = Math.round(B(near).y - (hb.y + hb.height));
  if (gap < MIN_HEADER_GAP) R.headerGap.push(h.name + ' → ' + near.name + ': ' + gap + ' px');
}
for (const n of top) if (n.type !== 'SECTION' && !ALLOW_OUTSIDE.test(n.name)) R.outsideSections.push(n.type + ' ' + n.name + ' (' + n.id + ')');
if (FOUNDATION_PAGE.test(page.name)) for (const n of page.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] }))
  if (!(n.type === 'COMPONENT' && n.parent.type === 'COMPONENT_SET')) R.foundationComponents.push(n.name + ' (' + n.id + ')');

const allSections = page.findAllWithCriteria({ types: ['SECTION'] });
for (const s of allSections) {
  const sb = B(s);
  const sets = s.children.filter(n => n.visible !== false && (n.type === 'COMPONENT_SET' || n.type === 'COMPONENT'));
  for (const n of sets) if (!inside(B(n), sb)) R.setOutside.push(n.name + ' вне ' + s.name);
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++)
    if (inter(B(sets[i]), B(sets[j]))) R.setOverlap.push(s.name + ': ' + sets[i].name + ' ∩ ' + sets[j].name);
  const kids = s.children.filter(n => n.visible !== false);
  if (kids.length) {
    const minX = Math.min(...kids.map(k => B(k).x)), minY = Math.min(...kids.map(k => B(k).y));
    const maxX = Math.max(...kids.map(k => B(k).x + B(k).width)), maxY = Math.max(...kids.map(k => B(k).y + B(k).height));
    const slack = Math.max(minX - sb.x, minY - sb.y, sb.x + sb.width - maxX, sb.y + sb.height - maxY);
    if (slack > MAX_SLACK) R.sectionSlack.push(s.name + ': запас ' + Math.round(slack) + ' px');
  }
}
for (const n of page.findAll(x => /^__TEST/.test(x.name))) R.strayTests.push(n.name + ' (' + n.id + ')');
for (const n of page.findAllWithCriteria({ types: ['COMPONENT_SET'] })) if (!(n.description || '').trim()) R.noDescription.push(n.name);
for (const n of page.findAllWithCriteria({ types: ['COMPONENT'] })) if (n.parent.type !== 'COMPONENT_SET' && !(n.description || '').trim()) R.noDescription.push(n.name);

const bg = Array.isArray(page.backgrounds) && page.backgrounds[0] && page.backgrounds[0].type === 'SOLID' ? hex(page.backgrounds[0].color) : null;
const counts = {}, ex = {};
for (const k of Object.keys(R)) { counts[k] = R[k].length; if (R[k].length) ex[k] = R[k].slice(0, MAX_EX); }
const hard = ['sectionOverlap', 'headerGap', 'setOutside', 'setOverlap', 'strayTests', 'noDescription', 'outsideSections', 'foundationComponents'];
return {
  tool: 'ds-test:hygiene', page: page.name, foundationPage: FOUNDATION_PAGE.test(page.name), sections: allSections.length, headers: headers.length,
  pageBg: bg, pageBgOk: PAGE_BG ? bg === PAGE_BG.toLowerCase() : null,
  counts, ex, ok: hard.every(k => R[k].length === 0) && (PAGE_BG ? bg === PAGE_BG.toLowerCase() : true),
};
