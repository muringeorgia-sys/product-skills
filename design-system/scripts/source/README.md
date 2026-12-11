# Скрипты анализа источника

Метод и порядок — [`../../references/source-analysis.md`](../../references/source-analysis.md). Здесь — что делает каждый скрипт и как запускать.

- Запуск — из корня проекта, где есть `node_modules/playwright` (браузерные скрипты). Другой путь к Playwright — переменная `PLAYWRIGHT_PATH`. Пакеты не ставить.
- Браузер по умолчанию — Edge (`--channel msedge`), headless. Сайт отдаёт капчу или пустую страницу в headless — `--headed` (окно за краем экрана).
- Все скрипты только читают: без кликов, ввода и отправки форм. Сеть — только публичные страницы источника, которые назвал пользователь, и только когда правила проекта это разрешают.
- Выход класть в `sources/` папки DS продукта (см. [`../../references/docs-structure.md`](../../references/docs-structure.md)) или во временную папку задачи.

| Скрипт | Что делает | Запуск | Выход |
|---|---|---|---|
| `css_extract.cjs` | Код страницы → CSS-переменные (`:root`, `body`, по селекторам, темы), правила состояний из таблиц стилей, состояния живых элементов через CDP `CSS.forcePseudoState`, классы-модификаторы, шрифты, тёмная тема через `prefers-color-scheme` | `node <скилл>/scripts/source/css_extract.cjs <url> --out <папка> [--mobile] [--force 20] [--no-dark]` | `css_vars.json`, `state_rules.json`, `forced_states.json`, `fonts.json`, `index.json` |
| `dom_dump.cjs` | Вычисленные стили видимых элементов по экранам прокрутки; телефоны и e-mail в текстах → «[скрыто]» | `node <скилл>/scripts/source/dom_dump.cjs <url> [<url>…] --out <папка> [--urls список.txt] [--frames 3] [--mobile] [--screenshot]` | `<slug>.json` на страницу, `<slug>_fNN.png` с `--screenshot` |
| `style_freq.mjs` | Частоты по сайту: цвета текста, фона, рамок; шрифты; стили текста; радиусы; тени; отступы; высоты контролов; компоненты по классам с подписями стиля. Цвета `lab()`, `oklch()`, `color()` пересчитывает в hex. С `--vars` — имена CSS-переменных у каждого значения | `node <скилл>/scripts/source/style_freq.mjs <папка или файлы> --out <сводка.json> [--md <сводка.md>] [--vars css_vars.json] [--top 25]` | сводка `.json` и `.md` |
| `app_res.mjs` | Исходники **своего** приложения: Android `res/values*` (цвета, размеры, стили; `values-night` = тёмная тема), Compose `Color(0x…)`, `.dp`/`.sp`, `lightColorScheme`/`darkColorScheme`, iOS `*.colorset` | `node <скилл>/scripts/source/app_res.mjs <папка репозитория> --out <app_res.json> [--md <app_res.md>]` | `app_res.json`, `.md` |
| `lib.cjs` | Общее: аргументы, загрузка Playwright, профили desktop и mobile, отключение анимаций | — | — |

`<скилл>` = `~/.claude/skills/design-system`.

## Профили

| Ключ | Окно |
|---|---|
| по умолчанию | desktop 1440×900, масштаб 1: 1 px кадра = 1 CSS px |
| `--viewport 1280x800` | desktop другого размера |
| `--mobile` | Pixel 7 Playwright: 412×839 CSS px, dpr 2,625, touch, мобильный UA |

## Входы `style_freq.mjs`

| Формат | Откуда |
|---|---|
| `{ frames: [{ elements }] }` | `dom_dump.cjs` — набор = файл |
| `{ elements }` | `ui/<кадр>.json` сайта в библиотеке скриншотов — набор = папка набора |

Файлы `*_states.json`, `css_vars*`, `fonts*`, `state_rules*`, `forced_states*`, `index.json` пропускаются: можно давать всю папку `sources/`.

## Проверено

10.12.2026 на `https://mashina.kg/` (desktop и mobile; Tailwind v4, тёмная тема классом `.dark`): `css_extract` — 621 переменная `:root`, 424–426 правил состояний (от загрузки к загрузке), правил `prefers-color-scheme` 0, эмуляция тёмной темы меняет 118 переменных, 20 живых элементов; `dom_dump` — 3 экрана, 597 элементов; `style_freq` — 265 уникальных элементов. `app_res.mjs` проверен только на учебной папке (Android, Compose, iOS) — на реальном репозитории не запускался.
