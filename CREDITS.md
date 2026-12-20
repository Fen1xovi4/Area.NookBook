# Атрибуция

## Код

Основано на [paper-aquarium](https://github.com/MrMoT9I/paper-aquarium) (MIT License, © MrMoT9I) — см. LICENSE.

## 3D-модели рыб (assets/models/pack/)

| Модели | Автор | Источник | Лицензия |
|---|---|---|---|
| 28 рифовых рыб (clownfish, bluetang, discus…) | JosKata | CGTrader, «Coral Reef Fish Collection animated — Game Ready pack 8» | Royalty Free (куплено; редистрибуция файлов запрещена — в публичные репозитории не выкладывать) |
| barramundi | Khronos Group (glTF Sample Assets) | github.com/KhronosGroup/glTF-Sample-Assets | CC0 1.0 |

Бесплатные shark, mantaray и dolphin (Quaternius, CC0) из игры убраны в августе 2026 —
модели выглядели чужеродно и плавали неправильно. Их строки в `SPECIES`
(tools/make-coloring.js) остались с пометкой `hidden` — коды угловых меток заняты насовсем.

Исходный архив купленного пака: `@NookBook/models-src.zip` (вне веб-корня и деплоя — специально).

## 3D-модели космоса

Новая серия из пяти моделей создана для Area.NookBook средствами Three.js
в `assets/space/models.js` и `assets/space/extra.js`. Для уже раскрашенных
листов первой серии сохранены исходные модели из `assets/models/space/`.

| Модель | Автор | Источник | Лицензия |
|---|---|---|---|
| rocket (Rocketship) | jeremy | [poly.pizza/m/ah8WSBbizA6](https://poly.pizza/m/ah8WSBbizA6) | CC-BY 3.0 |
| spaceship (Spaceship, Ultimate Space Kit) | Quaternius | [poly.pizza/m/Jqfed124pQ](https://poly.pizza/m/Jqfed124pQ) | CC0 1.0 |
| satellite (Satellite) | Poly by Google | [poly.pizza/m/1C3zb8Q9USk](https://poly.pizza/m/1C3zb8Q9USk) | CC-BY 3.0 |

Планета, облака, атмосфера, звёзды и выхлопы ракет — процедурные, рисуются кодом сцены.

## Лес и динозавры

Все модели обоих миров созданы для Area.NookBook средствами Three.js:
насекомые — `assets/forest/models.js`, динозавры — `assets/dino/models.js`,
долина с вулканом, пальмами, озером и камнями — `assets/dino/land.js`.
Сторонних моделей в этих мирах нет.

Фоны леса `assets/backgrounds/forest-01…03.jpg` — картинки, предоставленные
владельцем проекта (раньше были фонами сада).

## Ёлка (мир xmas)

Сцена, картинки, листы и модели в `assets/xmas/` — автор [paper-aquarium](https://github.com/MrMoT9I/paper-aquarium)
(aquarium.mrmot9i.com), используются с его разрешения. Модели сделаны им в Meshy.
