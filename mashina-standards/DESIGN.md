---
version: alpha
name: "Mashina.kg DS v.5"
description: "Интерфейс Mashina.kg: строго по токенам и компонентам; лендинги смелее в композиции. Собрано из design-system-v5.md, выгрузка 18.11.2026, подпись v94eae770-s8b2252b2-cda5a400."
colors:
  surface-canvas: "#ffffff"
  surface-container: "#f7f7f8"
  surface-raised: "#ffffff"
  surface-muted: "#eeeff1"
  content-primary: "#101114"
  content-secondary: "#505b6b"
  content-tertiary: "#656e7a"
  content-disabled: "#9b9ca4"
  fixed-light: "#ffffff"
  fixed-dark: "#101114"
  border-subtle: "#e1e3e6"
  border-control: "#707b8a"
  accent-solid: "#0069c9"
  accent-foreground: "#005fbf"
  accent-tint: "#e6f2ff"
  button-brand-secondary: "#cfe6ff"
  positive-solid: "#1fa840"
  positive-foreground: "{colors.positive-solid}"
  positive-tint: "#e1f5e5"
  negative-solid: "#e5484d"
  negative-foreground: "{colors.negative-solid}"
  negative-tint: "#fdecec"
  warning-foreground: "#895000"
  warning-tint: "#fff0d6"
  warning-solid: "{colors.promo-vip}"
  promo-vip: "#ffa000"
  listing-price-highlight: "#7e22ce"
  brand-primary: "#0094ff"
  brand-logo-accent: "#fabf00"
  segmented-selected-surface: "{colors.surface-raised}"
  segmented-selected-content: "{colors.content-primary}"
typography:
  tiny:
    fontFamily: "Google Sans Mashina"
    fontSize: 8px
    lineHeight: 10px
  micro:
    fontFamily: "Google Sans Mashina"
    fontSize: 10px
    lineHeight: 12px
  caption:
    fontFamily: "Google Sans Mashina"
    fontSize: 12px
    lineHeight: 16px
  body-s:
    fontFamily: "Google Sans Mashina"
    fontSize: 14px
    lineHeight: 18px
  input-content:
    fontFamily: "Google Sans Mashina"
    fontSize: 14px
    lineHeight: 20px
  body-m:
    fontFamily: "Google Sans Mashina"
    fontSize: 16px
    lineHeight: 20px
  body-l:
    fontFamily: "Google Sans Mashina"
    fontSize: 18px
    lineHeight: 22px
  title-s:
    fontFamily: "Google Sans Mashina"
    fontSize: 20px
    lineHeight: 24px
  title-m:
    fontFamily: "Google Sans Mashina"
    fontSize: 24px
    lineHeight: 30px
  title-l:
    fontFamily: "Google Sans Mashina"
    fontSize: 32px
    lineHeight: 40px
  heading-s:
    fontFamily: "Google Sans Mashina"
    fontSize: 36px
    lineHeight: 44px
  heading-m:
    fontFamily: "Google Sans Mashina"
    fontSize: 40px
    lineHeight: 50px
  heading-l:
    fontFamily: "Google Sans Mashina"
    fontSize: 44px
    lineHeight: 54px
  display-l:
    fontFamily: "Google Sans Mashina"
    fontSize: 56px
    lineHeight: 68px
  display-xl:
    fontFamily: "Google Sans Mashina"
    fontSize: 64px
    lineHeight: 78px
rounded:
  r0: 0px
  r4: 4px
  r8: 8px
  r12: 12px
  r16: 16px
  r24: 24px
  r32: 32px
  r40: 40px
  r999: 999px
spacing:
  s0: 0px
  s2: 2px
  s4: 4px
  s6: 6px
  s8: 8px
  s12: 12px
  s14: 14px
  s16: 16px
  s18: 18px
  s24: 24px
  s32: 32px
  s36: 36px
  s40: 40px
  s44: 44px
  s56: 56px
  s64: 64px
  s80: 80px
  s124: 124px
  s256: 256px
  s512: 512px
components:
  button-primary:
    backgroundColor: "{colors.brand-primary}"
    textColor: "{colors.fixed-light}"
    rounded: "{rounded.r12}"
    height: 40px
    padding: 16px
    typography: "{typography.body-s}"
  button-secondary:
    backgroundColor: "{colors.button-brand-secondary}"
    textColor: "{colors.accent-foreground}"
    rounded: "{rounded.r12}"
    height: 40px
  button-disabled:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.content-disabled}"
  input:
    backgroundColor: "{colors.surface-muted}"
    rounded: "{rounded.r12}"
    height: 40px
---

# Mashina.kg DS v.5

Собрано скриптом `03_scripts/stable/design_md/build.mjs` из `.claude/skills/requirements-to-design/references/design-system-v5.md` (выгрузка 18.11.2026, подпись `v94eae770-s8b2252b2-cda5a400`). Руками не править: обновился справочник — пересобрать.

## Overview

Классифайд авто Кыргызстана: частники и дилеры продают, покупатели ищут и проверяют. Готовые экраны продукта — строго по DS, без новых элементов. Лендинги — на основе DS, но смелее: крупная типографика, сильный первый экран, доказательства цифрами. Правило по типу экрана — `~/.claude/skills/mashina-design-reviewer/references/ds-by-screen-type.md`.

## Colors

Основной режим — Light. Dark — только если тёмная тема указана в требованиях.

| Токен | Light | Dark | Когда |
|---|---|---|---|
| surface-canvas | #ffffff | #0f0f10 | Фон страницы |
| surface-container | #f7f7f8 | #181919 | Карточки, секции |
| surface-raised | #ffffff | #252729 | Bottom sheet, диалог, поповер |
| surface-muted | #eeeff1 | #2d2e2f | Подложка полей, чипов, вторичных кнопок |
| content-primary | #101114 | #f2f2f2 | Основной текст и иконки, цена |
| content-secondary | #505b6b | #b1b1b1 | Подписи, метаданные, placeholder |
| content-tertiary | #656e7a | #9198a0 | Пояснения низкого приоритета |
| content-disabled | #9b9ca4 | #71767c | Только недоступные контролы |
| fixed-light | #ffffff | #ffffff | Текст на насыщенной заливке |
| fixed-dark | #101114 | #101114 | Текст на VIP и светлых плашках |
| border-subtle | #e1e3e6 | #3e4042 | Разделители |
| border-control | #707b8a | #838b96 | Граница поля, чекбокса, радио |
| accent-solid | #0069c9 | #0069c9 | Основная кнопка, выбранный контрол |
| accent-foreground | #005fbf | #70bfff | Ссылки, акцентный текст, фокус |
| accent-tint | #e6f2ff | #112f4a | Выбранный чип, инфо-плашка |
| button-brand-secondary | #cfe6ff | #112f4a | Фон Secondary-кнопки Brand |
| positive-solid | #1fa840 | #1fa840 | Только кнопка Positive |
| positive-foreground | → positive-solid | #45c169 | Текст Positive |
| positive-tint | #e1f5e5 | #12351f | Подложка успеха |
| negative-solid | #e5484d | #e5484d | Только кнопка Negative |
| negative-foreground | → negative-solid | #ff5059 | Текст ошибки |
| negative-tint | #fdecec | #421f24 | Подложка ошибки |
| warning-foreground | #895000 | #ffcc70 | Предупреждение |
| warning-tint | #fff0d6 | #3d2c14 | Подложка предупреждения |
| warning-solid | → promo-vip | → promo-vip | Кнопка-предупреждение |
| promo-vip | #ffa000 | #ffa000 | VIP, текст fixed-dark |
| promo-exclusive-gradient | #ffc367 → #e675f0 → #5bcbff | то же | Exclusive (бывший Premium) |
| listing-price-highlight | #7e22ce | #7e22ce | Подложка суммы объявления |
| brand-primary | #0094ff | #0094ff | Логотип, брендовые поверхности. Не для CTA |
| brand-logo-accent | #fabf00 | #fabf00 | Акцент логотипа |
| overlay-scrim | #000000 64% | #000000 64% | Затемнение под модалкой |
| overlay-scrim-50 | #000000 50% | #000000 50% | Затемнение 50% |
| state-hover | #000000 4% | #ffffff 8% | Слой hover поверх заливки |
| state-pressed | #000000 6% | #ffffff 10% | Слой pressed |
| state-primary-hover | #ffffff 20% | #ffffff 20% | Hover основной кнопки |
| state-primary-pressed | #000000 8% | #000000 8% | Pressed основной кнопки |
| segmented-selected-surface | → surface-raised | → neutral-600 #3d3f42 | Выбранный сегмент |
| segmented-selected-content | → content-primary | → fixed-light | Текст выбранного сегмента |
| surface-glass | #ffffff 8% | #ffffff 4% | Стекло с blur 24 |
| shadow-bottom-action-bar | #000000 16% | #000000 16% | Тень нижней панели |

`brand-primary` — логотип и брендовые поверхности; основная кнопка в v.5 тоже на нём (узел Button 959:119). `positive-solid` и `negative-solid` — только кнопки.

## Typography

Семейство **Google Sans Mashina**: Regular, Medium, Bold, Black, межбуквенный интервал 0. Нет шрифта в среде — Google Sans Flex того же начертания, замену указать.

| Роль | Размер / строка |
|---|---|
| Tiny | 8 / 10 |
| Micro | 10 / 12 |
| Caption | 12 / 16 |
| Body S | 14 / 18 |
| Input Content, Breadcrumbs | 14 / 20 |
| Body M | 16 / 20 |
| Body L | 18 / 22 |
| Title S | 20 / 24 |
| Title M | 24 / 30 |
| Title L | 32 / 40 |
| Heading S | 36 / 44 |
| Heading M | 40 / 50 |
| Heading L | 44 / 54 |
| Display L | 56 / 68 |
| Display XL | 64 / 78 |

## Layout

| Параметр | Значение |
|---|---|
| Spacing | 0, 2, 4, 6, 8, 12, 14, 16, 18, 24, 32, 36, 40, 44, 56, 64, 80, 124, 256, 512 |
| Corner radius | 0, 4, 8, 12, 16, 24, 32, 40, 999 |
| Input · Layout | min-height 40, padding 8 / 12, иконка 18, радиус 12, текст 14 |
| Textarea | min-height 96 |
| Button | высота small 30, обводка Outline 1 |
| Header | desktop: контент до 1408, min 1024, default min 1152<br>mobile: min 320, статус-бар 48, иконка 20 |
| Slider | бегунок 20 |

## Elevation

| Стиль | Параметры |
|---|---|
| Glass / Bottom action bar | background blur 24; тень 0, −2, blur 16, #000 16% |
| Elevation / Popover | тень 0, 4, blur 16, #000 10% |
| Headlight / Soft glow | layer blur 4 |

## Components

Компоненты и узлы Figma — раздел 6 источника. Новый элемент берёт размеры, отступы и состояния из ближайшего компонента v.5. Иконки — только из набора `Icons/<группа>/<имя>`, похожую не рисовать.

## Do's and Don'ts

- Do: цвет, отступ, радиус, текст — только значения из шапки этого файла.
- Do: существующий интерфейс вокруг изменения — снимок прода; редактируемое — только новое.
- Do: каждое состояние (пусто, загрузка, ошибка, успех) — отдельным кадром.
- Don't: новый элемент в готовом интерфейсе без замены существующим компонентом — сначала вопрос PO.
- Don't: значение не из списка без пометки «НЕТ В DS».
- Don't: старые «Design System» `cBVCpu…` и «DS:Mashina_Old» для макетов в Figma. HTML-прототипы `mashina-designer` пока на своей `design-system/`.
