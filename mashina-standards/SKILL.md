---
name: mashina-standards
description: "Стандарты Mashina.kg для агентов: где лежит правило оформления каждого артефакта (PRD, DESIGN.md по DS v.5, тексты, разметка, схемы, таблицы, Telegram) и как сверить результат перед сдачей. Запускай на: «проверь по стандартам», «соответствует ли стилю», «DESIGN.md», шаг сверки в mashina-mode и mashina-principles."
---

# Стандарты Mashina.kg

Здесь только указатели: правило живёт в одном месте, этот файл говорит, где. Принципы оценки (что считать нарушением) — скилл `mashina-principles`.

## Где стандарт

| Артефакт | Стандарт | Проверка без модели |
|---|---|---|
| PRD, мини-ТЗ | `~/.claude/skills/prd/references/prd-template.md` | `node ~/.claude/skills/prd/scripts/prd_tools.js check "<PRD>"` |
| Макет Figma, прототип, mid-fi | `DESIGN.md` рядом с этим файлом (DS v.5) + `~/.claude/skills/mashina-design-reviewer/references/ds-by-screen-type.md` | Цвета и размеры из шапки `DESIGN.md`; прототип — `scripts/check_prototype.js` скилла prd |
| HTML-прототип `mashina-designer` | `~/.claude/skills/mashina-designer/design-system/` (пока старая DS, перевод на v.5 — по запросу PO) | `build.cjs` и `shoot.cjs` скилла |
| Тексты интерфейса | `~/.claude/skills/mashina-ux-writer/references/glossary.md`, `patterns.md` | Термины по глоссарию |
| Push, SMS, email | скилл `release-channel-copy`, раздел «Тексты по каналу» | Длина и число SMS |
| ТЗ на разметку | скилл `analytics-spec` | Каждый параметр таблицы 1 есть в таблице 2 |
| Схемы | только Excalidraw: PNG + `.excalidraw` + HTML (скилл `excalidraw`) | Нет Mermaid и FigJam в итоге |
| Таблицы для людей | экран 1920×1200 без горизонтальной прокрутки, закрепление до 2 строк и 2 столбцов (`~/.claude/CLAUDE.md`) | Ширина при 1920 |
| Текст для Telegram | `python -I 03_scripts/stable/tg_text/tg_text.py <файл>` | Вывод скрипта без ручных правок |
| Названия фич | как в Jira, без пометок в скобках | Сверка с Jira |
| Документы проекта | имя без префиксов PRD_ и ТЗ_, с датой или версией; в папке спринта или `04_outputs/final/` (`_ВИКИ/index.md` не пополняется с 11.12.2026, загрузит sync Jarvis) | Файл в папке спринта или итогов |

## Как сверить

1. Найди артефакт в таблице. Открой стандарт, а не пересказ из памяти.
2. Запусти проверку без модели, если она есть. Её вывод главнее твоей оценки.
3. Расхождение — строкой «стандарт — где — что не так — как исправить». Найдено 3 и больше или провалена проверка без модели — артефакт возвращается автору.

## DESIGN.md

Собирается скриптом из справочника DS v.5, руками не править:

```bash
node 03_scripts/stable/design_md/build.mjs
```

Источник — `.claude/skills/requirements-to-design/references/design-system-v5.md` в проекте Mashina.kg. Обновился справочник (новая подпись свежести) — пересобери DESIGN.md.
