# Сломанная DS: что должен найти check

| Ошибка | Где | Код |
|---|---|---|
| Дубль id | components/button-primary.md: `id: button` (как у button.md) | `dup-id` (+ `id-file`) |
| Компонент в двух группах | components/badge.md: `group: [feedback, inputs]` | `multi-group` |
| Битая ссылка | components/text-field.md → `hint-{нет}.md` (фигурные скобки — чтобы общий check.mjs оркестрации пропускал её как шаблон) | `broken-link` |
| Нет токена | components/icon-button.md: `bg/ghost` | `unknown-token` |

Ожидаемо: `node ../../ds_docs.mjs check .` → код 1, все четыре кода в выводе.
