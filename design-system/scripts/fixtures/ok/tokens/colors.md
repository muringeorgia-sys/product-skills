# Токены цвета

Значения: [tokens.json](tokens.json). Здесь роль и правила выбора.

## Состав

| Токен | Light | Dark | Роль |
|---|---|---|---|
| `bg/primary` | #FFFFFF | #121212 | фон экрана и карточек |
| `bg/control` | #F0EFEF | #2A2A2A | заливка вторичных кнопок и полей |
| `accent/green` | #36B555 | #36B555 | главная кнопка |
| `text/primary` | #100F0F | #FFFFFF | основной текст |
| `text/on-accent` | #FFFFFF | #FFFFFF | текст на акцентном фоне |
| `border/default` | #E6E6E6 | #3A3A3A | рамка полей |

## Правила выбора

| Задача | Токен |
|---|---|
| Текст на зелёной кнопке | text/on-accent |

## Используется в компонентах (собирает скрипт)

<!--gen:token-usage-->
| Токен | Компоненты |
|---|---|
| bg/primary | [Поле ввода](../components/text-field.md) |
| bg/control | [Бейдж](../components/badge.md) · [Кнопка](../components/button.md) · [Кнопка-иконка](../components/icon-button.md) |
| accent/green | [Кнопка](../components/button.md) · [Кнопка (старая)](../components/old-button.md) |
| text/primary | [Бейдж](../components/badge.md) · [Содержимое кнопки](../components/button-content.md) · [Поле ввода](../components/text-field.md) |
| text/on-accent | [Содержимое кнопки](../components/button-content.md) |
| border/default | [Поле ввода](../components/text-field.md) |
<!--/gen-->
