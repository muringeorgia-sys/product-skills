# DS House в Figma: как устроена (образец для скилла `design-system`)

Дата: 2026-12-10. Файл `aXQpcB2qOlOQ30r5nqJvxs`, только чтение (`use_figma` читающими скриптами, 1 снимок). Плюс набор `ds-kit` (README, house-examples).
Обозначения: «набор» = component set; «вариант» = component внутри набора.

## 1. Страницы файла

Всего 45 страниц. Разделители — пустые страницы `-----` / `----`.

| Блок | Страницы (наборов) | Роль |
|---|---|---|
| Основа | Colors (0, 19 одиночных — мусор, см. п. 6) · Typography, Radius, Spacings (0) · Misc (1) | токены и служебное |
| Разделитель | `-----` | — |
| Паттерны | Cards (16) · Patterns (Old) (28) · Components (35) | составные блоки; Old и Components — старое |
| Разделитель | `----` | — |
| Компоненты, страница на семейство | Header & Top App Bar (8) · Sheets (1) · Tabs (9) · Button (7) · Badge (4) · Expansion (1) · BreadCrumbs (2) · Input (20) · ↪ Input (Label Inside) (8) · ↪ Input (Label Outside) (8) · Text Area (3) · Combobox (26) · Switchers (4) · Cells (10) · Chips (3) · Loading & Progress (4) · Alerts, Dialogs & Notifications (9) · Group Header & Block (5) · Collapse (4) · File Upload (5) · Rating (4) · Skeleton (1) · Error Page (2) · Pagination (8) · OTP Verification (2) · Banner & Ad (3) · Tab Bar & Write Bar (4) · Avatar (2) | основная библиотека |
| Разделитель | `----` | — |
| Сложные | Sidemenu (14 наборов, 37 одиночных) | составной компонент с зависимостями |
| Разделитель | `----` | — |
| Служебные | ⚛️ Atoms (29) · Draft (8) · Cover (0) · Rich Icon (1) · PIN Keyboard (3) · Utilities (1) | атомы, черновики, обложка |

- **Центр / обложка:** страница `Cover` — один фрейм `Covers` с текстами «Design System», «Work in Progress». Индекса (оглавления со ссылками на страницы) в файле **нет**.
- Подстраницы помечены `↪` (Input Label Inside / Outside — дочерние к Input).
- Последние страницы (Rich Icon, PIN Keyboard, Utilities) стоят после служебного разделителя — порядок нарушен.

## 2. Устройство страницы компонента

Образцы: Button (`8165:92616`), Badge (`8240:13025`), Sidemenu (`8730:2914`), Tabs (`8097:7759`). Снимок: секция Badge.

### Шаблон (Badge — самый чистый)
```
Section «Badge»  (фон #444444, отступ 100)
├─ .meta - header      инстанс шапки, x100 y100, ширина 1859
├─ Badge               набор, y620
├─ Badge Counter       набор, y860
└─ Section «Building Particle» (фон #4B4E50, y1080)
   ├─ Badge Indicator  атом
   └─ Badge Content    атом
```

| Элемент | Как сделано |
|---|---|
| Контейнер | одна SECTION на семейство, имя = имя главного набора (Button, Button Icon, FAB, Button Split, Quick Action — 5 секций на странице Button, в ряд по горизонтали, шаг 200) |
| Фон секции | #444444 (тёмно-серый), **не переменная**; Building Particle — #4B4E50. В Sidemenu и Tabs часть секций на переменной — единообразия нет |
| Шапка | инстанс `.meta - header` (набор с 8 вариантами на ⚛️ Atoms): бейдж с именем, заголовок со списком наборов («Badge, Badge Counter, Badge Indicator»), абзац «Что это и зачем / Где используется / варианты» |
| Подписи групп | инстанс `.components-descr` (5 вариантов, цвет purple) над группой — есть в Sidemenu; на Button и Badge подписей над наборами нет |
| Атомы | вложенная секция `Building Particle` внизу главной секции; там же `Button Content`, `Badge Content`, `Tab Content`, части Side Menu |
| Отступы | поля секции 100 (Button Split — 40). Шапка → первый набор: 84. Между наборами: 46 (Badge → Badge Counter), до Building Particle 26–288. Фиксированного шага **нет** |
| Порядок вариантов | по порядку осей в имени: Button `Type, Size, State` — сначала все State одного Size (Default, Hover, Pressed, Disabled, Loading), затем Size, затем Type. Badge `Size, Tone, Type`: на снимке ряды = Size L/M/S, колонки = Tone × Type (Solid, Soft, Outline) |
| Раскладка набора | наборы без Auto Layout (`layoutMode NONE`), сетка ручная |
| Примеры | Sidemenu: отдельная секция `Side Menu · Examples` с фреймами-сборками; отдельная `Side Menu · Dependencies` с иконками и частями (компоненты с префиксом `.Side Menu / Dependencies / …`) |

Отклонения от шаблона: в Tabs `.meta - header` лежит вне секции и дубль внутри Building Particle; в Sidemenu на холсте вне секций — 5 инстансов `Side Menu`, `Menu`, фрейм `listMenu-2`.

## 3. Description наборов (дословно)

### Button (`8188:5747`)
```
НАЗНАЧЕНИЕ: Запускает действие на экране: от главного до второстепенного и опасного.
Основная кнопка House. Мобильная ширина 343 (можно уже).
ГДЕ: любое действие на экране. Primary: главное действие экрана, одна на экран (Сохранить, Отправить). Accent: синее важное действие (Позвонить, Написать). Secondary: второстепенное рядом с главным. Outline: альтернатива с рамкой. Text: слабое действие без фона (Отмена, Пропустить).
НА ФОТО И ТЁМНОМ ФОНЕ: White (buttons/btn/White button, светлая плашка, в тёмной теме тёмная), Dark (buttons/btn/Dark button, тёмная, в тёмной теме светлая), Ghost (buttons/btn/Dark button opacity, полупрозрачная тёмная, одинакова в обеих темах). Эти три типа предназначены для кнопок поверх фото и на тёмном фоне.
SEMANTIC: у каждого типа есть версия Semantic для опасных действий (удалить, отказаться): Primary Semantic (красная заливка), Secondary Semantic (светло-красная заливка, красные текст и иконки), Outline Semantic (красная рамка), Text Semantic (красные текст и иконки).
РАЗМЕРЫ: L 56 крупная, для главного действия; M 44 стандартная; S 36 и XS 28 компактные, для плотных блоков.
СОСТОЯНИЯ: Default; Hover (opacity 0.75); Pressed (0.9); Disabled (токены Disabled, у всех Type одинаково); Loading (внутри Content включён Loader, левая иконка выключена, подтекст остаётся под строкой). Новых цветов для hover и pressed нет.
КАК: поставить экземпляр, выбрать Type, Size, State. Текст и иконки меняются в свойствах экземпляра: Label, Subtitle (+ Subtitle text), Icon left, Icon right, Left icon, Right icon. Двойной текст это L с включённым Subtitle.
УСТРОЙСТВО: Button → Content (Button Content). Size и Tone вложенного Content не менять.
ТОКЕНЫ: фон buttons/btn, текст foreground, граница borders. Semantic: заливка buttons/semantic/Negative/Solid (Primary) или buttons/semantic/Negative/Soft (Secondary), текст и иконки foreground/Negative text (перекраска в самом варианте кнопки, не тон атома), рамка borders/Negative border.
БАЛАНС: когда иконка одна, сторона без иконки получает отступ за счёт слоя Label wrap внутри Content (4 для L и M, 2 для S и XS), геометрия при двух иконках не меняется.
ПРАВИЛА: одна Primary на экран. Size и Tone вложенного Content не менять. Фон только из buttons/btn или buttons/semantic, новых токенов для hover и pressed не создавать. Длинная подпись не переносится и не усекается. В XS подтекст не включать (10 px).
НЕ ДЛЯ: кнопка только с иконкой — взять Button Icon; плавающее действие экрана — взять FAB; действие с вариантами — взять Button Split.
```

### Badge (`8245:90815`)
```
НАЗНАЧЕНИЕ: Бейдж-метка статуса или признака (Сдан, Новый, Hot).
ГДЕ: короткая метка статуса или признака рядом с контентом.
ВАРИАНТЫ: Size L 24, M 20, S 16. Tone: Neutral, Brand, Info, Positive, Negative, Warning. Type: Solid (сплошной), Soft (мягкий фон), Outline (рамка).
КАК: поставить экземпляр, выбрать Size, Tone, Type. Свойства: Label, Show label, Indicator (точка), Icon left, Icon right, Left icon, Right icon. Только значок: выключить Show label.
УСТРОЙСТВО: Badge → Content (Badge Content) → Indicator (Badge Indicator), иконка, подпись, иконка. Size и Tone вложенного Content на экземпляре не менять.
ТОКЕНЫ: Solid и Soft берут фон из buttons/btn, buttons/semantic, surface container или special color; текст и иконки из foreground; рамка Outline из borders.
НЕ ДЛЯ: числа (брать Badge Counter), действия (брать Button), длинного текста.
ПРАВИЛА: Size и Tone вложенного Content не менять. Только значок: выключить Show label. Brand (buttons/btn/Primary button) и Positive (buttons/semantic/Positive/Solid) почти совпадают по цвету, не смешивать в одном месте.
```

### Side Menu (`8731:15113`)
```
Боковое меню навигации: разделы, дерево пунктов, виджеты, профиль. Высота на весь экран.
ГДЕ: постоянная навигация слева от рабочей области.
ВАРИАНТЫ: type = default (280, полное меню), short (узкая панель 68, только иконки, подписи пунктов в подсказках), short+subcategory (узкая панель и панель подкатегорий поверх затемнения).
КАК: поставить экземпляр, выбрать type. Булевы свойства: Add Widget Slot (место под виджет, по умолчанию выкл), right-menu (колонка подсказок справа от узкой панели, только short, вкл), add sublist (второй блок пунктов внизу списка, вкл). Пункты, заголовки разделов, профиль и виджеты меняются внутри экземпляра.
УСТРОЙСТВО: Brand Header → Section Header + Tree States (пункты Item) → Widget Slot / Widget → Footer Action → Profile. Short использует Rail, short+subcategory ещё Subcategory Panel и Overlay. Части с точкой в названии только внутри Side Menu.
ТОКЕНЫ: фон surface container (Primary, Accent, Secondary), границы borders/Divider и borders/Grey blue, затемнение misc/overlay/low, тексты Body small 500 (пункты) и Label xxsmall 500 (заголовки разделов).
НЕ ДЛЯ: узкого вида через Side Menu / Compact Rail (брать type=short).
ПРАВИЛА: подпись пункта (show description) цветом foreground/Secondary text, не Tertiary (контраст 2,7). Части с точкой в названии используются только внутри Side Menu.
```

### Структура блоков

| Блок | Button | Badge | Side Menu | Что в нём |
|---|---|---|---|---|
| НАЗНАЧЕНИЕ | да | да | **без метки** (первая строка есть) | одна фраза: что делает |
| ГДЕ | да | да | да | по роли, места только «например» |
| ВАРИАНТЫ | **нет**, вместо — НА ФОТО, SEMANTIC, РАЗМЕРЫ, СОСТОЯНИЯ | да | да | оси и значения с числами (L 24 …) |
| КАК | да | да | да | как поставить и какие свойства крутить |
| УСТРОЙСТВО | да | да | да | цепочка вложенности `A → Content (атом)` |
| ТОКЕНЫ | да | да | да | имена групп токенов, без hex |
| НЕ ДЛЯ | да | да | да | что взять вместо |
| ПРАВИЛА | да | да | да | запреты; повтор «Size и Tone вложенного Content не менять» |
| сверх 8 | БАЛАНС | — | — | — |

Охват: блок НАЗНАЧЕНИЕ в начале у 154 из 267 наборов на рабочих страницах. Полностью по стандарту: Button, Badge, Cards, Components, Header, Atoms, Sidemenu (кроме самого Side Menu). Старый формат или свободный текст: Input (19 из 20), Combobox (26), Switchers, Chips, Alerts, Collapse, Rating, Loading. Пустых description нет.

## 4. Свойства компонентов

| Набор | Варианты (оси) | Булевы | Instance Swap | Текст | Выставлено наружу |
|---|---|---|---|---|---|
| Button (300) | Type ×12, Size ×5 (L, M, S, XS, SM), State ×5 | — | — | — | `Content` → Button Content |
| Button Content (25) | Size ×5, Tone ×5 (Disabled, Brand White, Primary text, Inverted text, Brand Dark) | Subtitle, Icon left, Icon right, Loader, Show label | Left icon, Right icon | Label, Subtitle text | — |
| Badge (54) | Size ×3, Tone ×6, Type ×3 | — | — | — | `Content` → Badge Content |
| Badge Counter (27) | Size ×3, Tone ×3, Type ×3 | — | — | — | `Content` → Badge Content |
| Badge Content (27) | Size ×3, Tone ×9 | Show label, Indicator, Icon left, Icon right | Left icon, Right icon | Label | — |
| Badge Indicator (28) | Size ×4, Tone ×7 | — | — | — | — |
| Side Menu (9) | type ×3, role ×3 (developer, user, business) | Add Widget Slot, right-menu, add sublist | — | — | 18 × `.Side Menu / Item / Primary` |

Принцип:
- У родителя — только оси вариантов (вид). Весь контент (текст, иконки, включатели) — в атоме, выставлен наружу через `isExposedInstance`.
- Имена свойств атомов одинаковы: `Label`, `Icon left` / `Icon right` (Boolean), `Left icon` / `Right icon` (Instance Swap), `Show label`.
- Атомы House: `Button Content`, `Tab Content`, `Badge Content` (+ `Badge Indicator`), `Quick Action Content`. Части сложного компонента — с точкой: `.Side Menu / Item / Primary`, `.tab / Lead`, `.tab / Tail`.
- Тон атома (`Tone`) описывает цвет текста и иконок, а не фон: `Primary text`, `Inverted text` зависят от темы, `Brand White`, `Brand Dark` — нет (ds-kit `house-atom-pattern-guide.md`).

## 5. Переменные и стили

| Коллекция | Режимы | Переменных | Группы (число) |
|---|---|---|---|
| Theme color | Light, Dark | 113 (103 цвета, 10 чисел) | surface page 2 · surface container 12 · surface body 2 · buttons 16 · input 6 · foreground 18 · borders 9 · special color 31 · misc 5 · effect 12 |
| Primitives.color | Light | 138 | Main 126 (`Main/white-black/0…`) · Side Menu 12 |
| Primitives.setting | Mode 1 | 142 | Size 19 · Spacing 18 · Corner radius 12 · iconWeight 4 · Font 76 · Border width 5 · Side Menu 8 |
| Typography | Mobile | 67 | family 1 · weight 4 · size 29 · line-height 33 |
| Spacing | Mode 1 | 40 | base 14 (`base/0`, `base/50` …) · button group 23 · side menu 3 |
| Sizes | Mode 1 | 29 | icon 5 · input 3 · combobox 3 · button 6 · fab 5 · chips 3 · icon weight 4 |
| Border & Radius | Mode 1 | 40 | radius base 12 · border 5 · radius input 4 · radius button 5 · radius modal 4 · radius chips 5 · side menu 5 |

- Слои: примитивы (`Primitives.*`) → семантика с темой (`Theme color`, группы по роли: surface, foreground, borders, buttons) → компонентные (`radius button`, `button group`, `Sizes/button`).
- Стили текста: 52, группы `Caption` 5 · `Body` 7 · `Label & Button` 12 · `Title` 14 · `Headline` 8 · `Display` 6. Имя = группа/размер/вес: `Caption/Caption medium 500`, шрифт House-Lato.
- Стили заливки: 7 без групп. Эффекты: 4 (`Glass-main-card`, `Global shadow`, `Hover-shadow`, `Menu-shadow`).

## 6. Как избегают дублей (и где не избежали)

Что работает:
- **Атом содержимого** хранит внутрянку один раз: правка `Button Content` меняет 300 вариантов Button; `Tab Content` общий у Tab-line и Tab-segment; `Badge Content` общий у Badge и Badge Counter.
- **Страница на семейство**, секция на набор: Button, Button Icon, FAB, Button Split, Quick Action — одна страница Button.
- **Точка в имени** = внутренняя часть, не для прямого использования (`.Side Menu / Item / Primary`); description Side Menu это закрепляет.
- **Зависимости сложного компонента** собраны в одну секцию `Side Menu · Dependencies` с префиксом `.Side Menu / Dependencies / …`.
- Служебные компоненты документации (`.meta - header`, `.components-descr`, `.meta-status-project`, `.meta / tokens`, `.meta / platform`) — одни на файл, на ⚛️ Atoms.

Где дубли остались (проверка по именам наборов):
| Дубль | Где |
|---|---|
| `Category-card` | Cards, Components ×2 |
| `price` | Cards, Components |
| `Search chips`, `Filter` | Components, ⚛️ Atoms |
| `Search` | Components, Input |
| `.components-descr` | Input, ⚛️ Atoms |
| `Ad` | Banner & Ad ×2 |
| `Tab Content (старый, удалить после публикации)` рядом с новым `Tab Content` | Tabs |
| `Large Buttons` (32), `Medium button`, `Small Button`, `FAB button`, `Extended FAB` — старые кнопки | Components (рядом с новой страницей Button) |
| компоненты «Основные характеристики (плитка)», «Документы у продавца», «Price Statistics Card» ×5 | Colors (страница токенов) |

## 7. Итог

### Что взять в скилл

| # | Правило | Пример из House |
|---|---|---|
| 1 | Одна страница на семейство, одна секция на набор; имя секции = имя набора | страница `Button`: секции Button, Button Icon, FAB, Button Split, Quick Action |
| 2 | В каждой секции шапка-инстанс одного служебного компонента: имя, список наборов, «что это / где / варианты» | `.meta - header` в секции Badge: «Badge, Badge Counter, Badge Indicator» |
| 3 | Атомы и внутренние части — во вложенной секции внизу той же секции | `Building Particle` в Badge: Badge Indicator, Badge Content |
| 4 | Внутрянку, которая повторяется в вариантах, выносить в атом с осями Size и Tone | `Button Content` (Size ×5, Tone ×5) внутри 300 вариантов Button |
| 5 | Контентные свойства — в атоме, наружу через выставленный экземпляр; у родителя только оси вида | Button: Type, Size, State + `Content` (isExposedInstance) |
| 6 | Одинаковые имена свойств во всех атомах | `Label`, `Icon left`, `Icon right`, `Left icon`, `Right icon`, `Show label` в Button Content и Badge Content |
| 7 | Один атом на несколько компонентов | `Badge Content` в Badge и Badge Counter; `Tab Content` в Tab-line и Tab-segment |
| 8 | Внутренние части — с точкой в начале имени и путём владельца | `.Side Menu / Item / Primary`, `.Side Menu / Rail` |
| 9 | Зависимости сложного компонента — в отдельной секции `<Имя> · Dependencies` | `Side Menu · Dependencies`, `.Side Menu / Dependencies / plus / Style=Line` |
| 10 | Сборки-примеры — отдельной секцией `<Имя> · Examples`, не на холсте россыпью | `Side Menu · Examples` (`Side Menu · Review`) |
| 11 | Description набора — 8 блоков с метками, первая строка `НАЗНАЧЕНИЕ:` | Badge `8245:90815` (дословно в п. 3) |
| 12 | В description токены именем группы, без hex; ограничения по роли, не по экранам | Badge: «фон из buttons/btn, buttons/semantic…»; «ГДЕ: короткая метка рядом с контентом» |
| 13 | НЕ ДЛЯ всегда называет замену | Button: «кнопка только с иконкой — взять Button Icon» |
| 14 | Состояния без новых цветов: hover/pressed через opacity, disabled — своими токенами | Button: Hover 0.75, Pressed 0.9, «Новых цветов для hover и pressed нет» |
| 15 | Переменные в три слоя: примитивы → семантика с режимами Light/Dark → компонентные | `Primitives.color/Main/…` → `Theme color/foreground/…` (Light, Dark) → `Border & Radius/radius button` |

### Чего у House нет или сделано плохо

| Проблема | Пример | Что делать в скилле |
|---|---|---|
| Нет центра и индекса в Figma | `Cover`: только «Design System / Work in Progress» | центр — md-файл `Дизайн-система-<Продукт>.md`; в Figma — обложка с паспортом и ссылками |
| Дубли наборов в разных группах | `Category-card` ×3, `Search chips` в Components и Atoms, старые кнопки в Components | реестр с уникальным id и одной группой; скрипт дублей по именам |
| Старое не удалено | `Tab Content (старый, удалить…)`, страницы `Patterns (Old)`, `Components`, `Draft` | статус в реестре (`deprecated`) и чистка по плану |
| Компоненты на странице токенов | Colors: «Документы у продавца» ×5 | гигиена: на страницах основы компонентов нет |
| Description расходится со свойствами | Button: в Size есть `SM`, в тексте нет; Side Menu: ось `role` не описана | тест: каждое значение оси упомянуто в ВАРИАНТЫ |
| Метки блоков не везде | Side Menu без `НАЗНАЧЕНИЕ:`; Button без `ВАРИАНТЫ`, но с 4 своими блоками | линтер 8 блоков, лишние блоки — внутрь ВАРИАНТЫ |
| Стандарт применён не ко всем | Input 1 из 20, Combobox 0 из 26 | охват description в реестре, массовый проход после пилота |
| Фон секций не токеном, отступы случайные | #444444; шапка → набор 84, между наборами 26–288 | правило: фон секции переменной, фиксированный шаг |
| Мусор вне секций | Sidemenu: 5 инстансов и `listMenu-2` на холсте; Tabs: шапка вне секции | проверка гигиены: всё внутри секций |
| Подписи групп не везде | `.components-descr` есть в Sidemenu, нет на Button и Badge | подпись над каждым набором |
| Наборы без Auto Layout | Button, Badge: `layoutMode NONE` | допустимо; порядок вариантов фиксировать по осям |
| Токены компонентов в общих коллекциях | `Side Menu` в Primitives.color и Primitives.setting | компонентные токены — в своей коллекции или группе, не в примитивах |
| Стили заливки без групп | 7 paint styles в корне | при наличии переменных — не плодить paint styles |
| Выгрузок вне Figma нет | сигнатуры и токены считаются на лету (ds-kit README, раздел 4) | `figma/signatures.json` и `tokens/` после каждой сборки |

Не известно: опубликована ли библиотека и какие страницы публикуются; правила раскладки вариантов (документа нет, вывод по координатам).
