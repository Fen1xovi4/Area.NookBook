# Area.NookBook — Paper Aquarium

Форк [paper-aquarium](https://github.com/MrMoT9I/paper-aquarium) (MIT, лицензия сохранена в LICENSE).
Интерактивная детская игра: раскрашенный бумажный лист фотографируется и персонаж
оживает в 3D-сцене. Node.js 18+ без зависимостей + Three.js, один Docker-контейнер.

## Миры

Пять типов пространства, мир выбирается на главной при создании и записывается в
`meta.json` (`world: aquarium|space|xmas|forest|dino`; нет поля = аквариум — все старые):

- **aquarium** — `demos/realistic-tank.html` (живой прод-код, трогаем минимально).
  Лучи света с поверхности и взвесь в воде — отдельный слой `assets/tank-fx.js`
  (`TankFx`): лучи рисуются на дальней глубине, за рыбками, и ложатся на любой фон;
- **space** — `demos/space.html`: модели летают по орбитам в кадре; фон —
  картинка (`assets/backgrounds/space-*.jpg`, выбор в админке), без неё —
  процедурная планета со звёздами; есть «готовые модели» из набора.
  Витрина без создания мира: `/demos/space.html?preview`.
  Пять моделей (nova, shuttle, orbiter, saucer, station) **строятся кодом** в `assets/space/models.js` + `extra.js`
  (`SpaceModels`, в манифесте `model: 'space:<имя>'`), полёт —
  `assets/space/flight.js`, витрина — `preview.js`. Рисунок ложится только
  на детали с материалом `paint:*`; стекло, металл и огни свои — на листе
  они серые (контуры `paint` в `tools/contours.json`).
  Первая серия (rocket/spaceship/satellite, glTF в `assets/models/space/`)
  помечена `legacy: true`: её напечатанные листы распознаются и ложатся на
  старые glTF, но в печать, PDF и меню «готовых» она не попадает, а готовые
  записи без рисунка показываются новыми моделями (`SpaceModels.stock()`:
  rocket→nova, spaceship→shuttle, satellite→orbiter). Строки `legacy` не удалять.
  Луноход, кит и робот (rover, spacewhale, astrobot) убраны 2026-12-13:
  строки в `SPECIES` остались с `hidden: true` ради кодов меток.
  Полёт: у каждой модели свой слой глубины (`lane` в flight.js), он медленно
  ходит от переднего плана к дальнему; на экране модели не толкаются:
  встретившись на близкой глубине, расходятся по ней (`shift`).
  Пилот в иллюминаторе: в «Управлять моделями» (admin `?only=fish`) к модели
  можно приложить фото лица — `POST/DELETE …/fish/<id>/face` (с паролем),
  файл `<id>.face.jpg` рядом с записью, в записи `face` = метка времени
  (версия для экрана). С телефона — по QR: экран управления берёт билет
  (`POST …/face-ticket`, 15 минут, в памяти) и показывает ссылку на
  `/t/<id>/pilot?f=&k=` (pilot.html); по билету телефон ставит фото одной
  модели без пароля. Редактор фото общий — `assets/space/pilot-photo.js`.
  Окна моделей описаны в `windows` (models.js/extra.js),
  фото ложится куполом на стекло (`faceCap`); у legacy-glTF окон нет.
  Фото лица — персональные данные: упомянуто в terms.html, уходит в корзину
  вместе с моделью.
  Имя модели («чей корабль»): `PATCH …/fish/<id> {name}` (пароль, до 24 знаков),
  видно только в управлении (кнопка в карточке); на экране космоса подписей нет.
  Небо — `assets/space/sky.js` (`SpaceSky`): мерцают звёзды, нарисованные на
  фоне (яркие точки ищет `pick`), раз в 16–38 с пролетает падающая звезда;
  оба слоя — на дальней глубине, за кораблями.
  Шейдеры эффектов (и здесь, и в аквариуме) пишем без расчёта на highp и
  без растущего времени: фазы сворачиваем в JS, как в `assets/xmas/water.js`.
  Проверка без сервера: `node --test tools/space.test.js`;
- **forest** — `demos/forest.html` (добавлен 2026-12-20): бабочки и другие
  летающие насекомые на фоне картинки (`assets/backgrounds/forest-*.jpg`,
  выбор в админке, как в космосе). Шесть моделей (butterfly, swallowtail, moth,
  darter, bumblebee, ladybird) строятся кодом в `assets/forest/models.js` на
  том же движке `SpaceModels` (`register`), в манифесте `model: 'forest:<имя>'`,
  лист — вид сверху (`top`). Имена не повторяют скрытые строки бывшего сада
  (butterflymonarch, ladybug, bee, dragonfly…) — у тех свои коды меток.
  Развёртка насекомых зеркальная (`mirror` в `register`): летят они спинкой к
  зрителю, и без зеркала рисунок лёг бы наоборот, левое крыло на правое.
  Полёт — `assets/forest/flight.js` (`ForestFlight`): у вида своя повадка
  (порхание с планированием, рывки стрекозы, шмель вразвалку), слои глубины
  как в космосе, цели выбираются подальше от соседей, встречные расходятся.
  Пыльца в воздухе — `assets/forest/air.js`. Под насекомыми бежит тропа с
  цветами (`assets/nature-trail.js`, общая с динозаврами), на цветы садятся.
  Дальние деревья, папоротники и цветы не прозрачные, а в дымке фона за
  ними (`trail.haze(фон, renderer)`, размытая картинка через ту же кривую
  ACES): с простой прозрачностью сквозь стволы просвечивало фото и деревья
  шли на зрителя призраками. Растворяются только земля и самый дальний край.
  Прилёт и посадка — подлёт с ограниченным ускорением (`steer` во flight.js),
  без «притягивания» к цели; садится ближайший, кто ближе 9. Плавность
  стережёт тест «без рывков» в `tools/forest.test.js`.
  Крылья — плёнка без толщины: у левого крыла порядок вершин обратный, иначе
  в превью съёмки и миниатюрах (материал с рисунком односторонний) оно пропадёт.
  Витрина: `/demos/forest.html?preview` (сразу в полёте; карточки — `&models`).
  Проверка: `node --test tools/forest.test.js`;
- **dino** — `demos/dino.html` (добавлен 2026-12-20): динозавры **ходят по
  земле и ничего не проходят насквозь** — это главное требование мира, его
  стережёт `node --test tools/dino.test.js` (гонять после любой правки ходьбы
  или расстановки). Пять моделей (trex, raptor, triceratops, stegosaurus,
  brachiosaurus) — `assets/dino/models.js` (`DinoModels`: скелет ног `RIGS`,
  обратная кинематика `reach`), в манифесте `model: 'dino:<имя>'`, лист сбоку.
  Долина — `assets/dino/land.js` (`DinoLand`): препятствия `OBSTACLES` —
  круги и капсулы (озеро, камни, пальмы, бревно, гнездо, кости), у каждого
  точное расстояние до края (`nearest`); `SPOTS` — где пьют и пасутся.
  Между любыми двумя препятствиями щель либо ≥ 4.2 (проходит самый крупный),
  либо они стоят вплотную — иначе появятся запертые карманы (тест проверит).
  Ходьба — `assets/dino/walk.js` (`DinoWalk`): поле = видимая в кадре земля ∩
  арена, сетка 0.5; путь ищется «волной» от самого динозавра (другие
  динозавры — тоже препятствия), цель выбирается только из достижимых
  клеток; тело — три круга вдоль хребта, после шага — жёсткое расталкивание
  (`settle`); стопы стоят на земле, пока нога не шагнёт. Новички входят
  из-за края кадра и доходят до поля тем же поиском пути (`guest`). В толпе
  и на узком экране все мельчают (`crowd`). Фона-картинки нет: сцена своя.
  Камеру ставит `DinoLand.aim` — её же зовут тесты; менять только там.
  Экран идёт по тропе (`DinoLand.tour`): ходьба считается в неподвижном
  широком кадре `field`, а видимая камера (`aim(camera, aspect, true)`) шагает
  по `NatureTrail.path`; модели и препятствия повторяются кругами по 32,
  зритель — тоже препятствие (`viewer` в расталкивании). Тело в сцене — одна
  кожа со скелетом (`assets/dino/skin.js`, `DinoSkin`) с той же рамкой
  развёртки, что в painted-uv; лист, миниатюры и превью съёмки по-прежнему
  берут статические меши.
  Витрина: `/demos/dino.html?preview[&art][&n=3]`;
- **xmas** — `demos/xmas.html`: ёлка подо льдом, игрушки приносят праздничные
  герои или рыбки. Сцена, модели и листы — из апстрима, с разрешения автора
  (в его публичном репо их нет), всё лежит в `assets/xmas/`.
  В git только код и json: модели, картинки, листы и PDF ёлки в репозиторий
  **не отправляем** (решение владельца), они живут локально и на сервере.
  Игрушки — обычные записи `fish`, предел свой (`AQUA_MAX_TOYS`, 150).
  Листы — в отдельном `assets/xmas/manifest.json`: коды меток частично
  совпадают с космосом, лесом, динозаврами (и бывшим садом), **в общий список их складывать нельзя**,
  наборы разводит `assets/xmas/sheets.js`. «Мои рыбки» носят игрушки через
  `/carriers`: экран видит токены, а не коды чужих аквариумов.

Бывшие миры **garden** (сад) и **football** (футбол) убраны 2026-12-11: страницы,
модели, фоны, листы и PDF удалены. Их пространства сервер при старте переносит
в `data/trash-tanks` (`RETIRED_WORLDS` в server.js — не убирать, иначе
worldOf() откроет их аквариумами). Их 7 строк в `SPECIES` остались с
`hidden: true` — ради кодов меток, удалять нельзя.

Новый мир прописывается в нескольких местах сразу (пропустишь одно — где-то
останутся аквариумные слова или не оживёт лист): `server.js` (`WORLDS`,
`WORLD_PAGES`, префикс фонов в `builtinWorld`), `index.html` (`WORLDS`,
`COUNTERS`), `assets/i18n.js` (ключи с суффиксом `.<мир>` на трёх языках —
образец `.forest`/`.dino`, плюс счётчик в `PLURALS`), `assets/world-page.js`
(`HAS_PACK`, `HAS_BG`, `PACK_ICO`), `admin.html` (`WORDED`, `BUILT`),
`capture.html` (`BUILT`, `builtWorld`), `print.html` (`known`),
`assets/fish-thumbs.js`, `tools/make-coloring.js` и `tools/silhouettes.html`
(`BUILT` и подключение скрипта моделей).

`pageFor()` в server.js читает meta и отдаёт страницу мира. Новые страницы
собраны на общих модулях: `assets/world-page.js` (меню/опросы/превью),
`assets/world-page.css`, `assets/painted-uv.js`
(планарная UV по рамке листа: side/top/front — та же таблица осей, что в
`tools/silhouettes.html`; разойдутся — рисунок ляжет на модель боком).
Виды фильтруются по полю `world` в `assets/coloring/manifest.json` — он
по-прежнему единственный список видов (print.html: `?world=`, capture.html
узнаёт мир из meta и не пускает листы чужого мира).

Модели рыб: купленный пак CGTrader «Coral Reef Fish Collection» (28 рифовых рыб,
Royalty Free — на своём сервере можно, редистрибутить файлы нельзя) + barramundi
(CC0 Khronos, без листа — на него ссылается живая рыбка в аквариуме 2gsj8dgr3h,
не удалять). Итого 29 видов, 12 с листами раскрасок. Бывшие shark/mantaray/dolphin
(CC0 Quaternius) убраны из игры, но их строки в `SPECIES` остались с `hidden: true` —
удалять их оттуда нельзя, иначе сдвинутся коды меток видов ниже. См. `CREDITS.md`.
Исходный архив купленного пака: `../models-src.zip` (держать ВНЕ assets/ — всё в assets/
раздаётся сайтом, а платный пак публиковать нельзя).

## Нагрузка сервера

Решения перенесены из апстрима (коммиты b921dae, 3af6978, 10cc8dd, 577c872,
608a926, 6b14575, 150d4fd; remote `upstream` → MrMoT9I/paper-aquarium):

- **Экран слушает поток** `GET /api/t/<id>/events` (SSE), а не опрашивает
  сервер: снимок settings+fish при подключении, дальше только изменения.
  Опросы `/fish` и `/settings` остались запасным путём (15/10 с) и отдают
  ETag + 304 из кэша в памяти (`pollCache`, свежесть по mtime). Клиентская
  схема одна для всех миров: `demos/realistic-tank.html` и
  `assets/world-page.js` (`startUpdates`/`openLive`/`startPolling`).
- **В `data/` пишем только через `writeData()` / `removeData()`** — они ведут
  счётчик размера для лимита `AQUA_MAX_DATA_MB`. Полный обход папки — раз
  в сутки, асинхронно (`rescanData`); у потолка чаще. Голый
  `fs.writeFileSync` в data разъедет счётчик.
- После записи, меняющей то, что видит экран, зови `notify(t)` — иначе
  подписчики узнают только с тика (2 с).
- Пределы потоков: 50 на пространство, 2000 всего, сверх — 503.
- Docker: healthcheck списком без шелла, `init: true`, ротация логов
  50 МБ × 3 — применяются при пересоздании контейнера (`up -d --build`).
- Не перенесён аудит безопасности апстрима (32b0eb9: CSP, таймауты, scrypt
  async, лимиты перебора, read_only контейнер) — отдельная работа.

## Продакшн

- **Домен:** https://area.nookbook.pl (DNS уже настроен → 157.173.97.19)
- **SSH:** `ssh deploy@157.173.97.19` (ключевая авторизация, без пароля; uid 1000)
- **Путь на сервере:** `/srv/apps/area-nookbook`
- **Контейнер:** `aqua` (compose: `docker-compose.prod.yml`), наружу порты НЕ открывает —
  только `expose: 8000` во внутренней docker-сети
- **Reverse proxy:** Traefik v3 (`/srv/proxy/`, контейнер `traefik`), внешняя docker-сеть `web`,
  certresolver называется **`le`** (не `letsencrypt` — в апстримном compose было иначе, уже поправлено)

### ⚠️ Чужие проекты на VPS — не трогать

На сервере живут независимые проекты: `/srv/apps/CryptoBotWeb`, `/srv/apps/CalcAdmin`,
`/srv/apps/MSAwebService` и сам Traefik в `/srv/proxy/`. К ним не прикасаемся:
не редактируем файлы, не перезапускаем контейнеры, не меняем сети и не открываем
порты 80/443/8000+ наружу. Любая наша работа — только внутри `/srv/apps/area-nookbook`.
Папка `C:\Users\Asdmin\Desktop\VsCodeProjects\@CLOUDE\CryptoBotWeb` локально — только чтение
(источник справки о VPS).

## Деплой

Git-remote: https://github.com/Fen1xovi4/Area.NookBook (origin). В репозитории
НЕТ моделей (`assets/models/**` в .gitignore, из истории вычищены filter-repo:
платный пак перезаливать нельзя, бесплатные решили тоже не публиковать) —
поэтому деплой НЕ через git: свежий клон неиграбелен, модели живут только
локально и на сервере. Заливаем tar-ом по SSH из корня проекта:

```bash
tar czf - --exclude=.git --exclude=data --exclude=server.log --exclude=.env . \
  | ssh deploy@157.173.97.19 'tar xzf - -C /srv/apps/area-nookbook'
ssh deploy@157.173.97.19 'cd /srv/apps/area-nookbook \
  && cp -r assets/models/pack/* pack/ \
  && docker compose -f docker-compose.prod.yml up -d --build'
```

Нюансы:
- Compose монтирует `./pack:/app/assets/models/pack:ro` — рабочая копия пака на сервере
  лежит в `/srv/apps/area-nookbook/pack/`, поэтому после изменения моделей нужен `cp -r` выше.
  Это касается ТОЛЬКО аквариумного пака: модели космоса лежат в
  `assets/models/space/`, едут с tar-ом и в `pack/` их копировать не нужно.
- `--exclude=data` обязателен: в `data/` на сервере живые детские аквариумы, затирать нельзя.
  Бэкапить её — простым архивом этой папки.
- `.env` на сервере: `DOMAIN=area.nookbook.pl` (+ лимиты AQUA_*). `--exclude=.env`
  в tar обязателен — иначе локальный `.env` затрёт серверный.
- Проверка после деплоя: `curl -s https://area.nookbook.pl/api/pack` — должно вернуть 29 видов;
  `docker ps --filter name=aqua` — статус healthy.

## Пайплайн моделей (если добавляем/меняем виды)

1. GLB (CC0/CC-BY, poly.pizza / Sketchfab / Khronos) → `npx gltf-pipeline -i x.glb -o <папка>/<name>.gltf --separate`.
   Аквариумные рыбы — в `assets/models/pack/<name>/`; виды других миров — в
   `assets/models/space/` (НЕ в pack: на проде pack затенён
   read-only bind-mount-ом, см. «Деплой»).
   Процедурные модели космоса вместо этого — функция-строитель в
   `assets/space/extra.js` (`SpaceModels.register`), нос +Z, верх +Y,
   раскрашиваемые детали — материал `paint:<цвет>`; в `SPECIES` и
   `model-sources.json` — `model`/`url: 'space:<имя>'`, `frame: 'identity'`,
   плюс профиль полёта в `assets/space/flight.js` и поза в `models.js`.
   Лес и динозавры — так же, в `assets/forest/models.js` и
   `assets/dino/models.js` (ключи `forest:<имя>`, `dino:<имя>`; цвета, позы
   карточек и проекцию передают третьим аргументом `register`); профиль —
   в `forest/flight.js` или `dino/walk.js`, динозавру ещё ноги в `RIGS`.
   Смотровая для таких моделей: `/tools/toy-view.html?names=a,b[&art=1]`.
2. Ориентация: если модель не «нос → +Z, спина → +Y», повернуть
   `node tools/normalize-gltf.js <файл.gltf> <градусы> [x|y|z]` (ось по умолчанию Y;
   вертикальную ракету кладут поворотом 90 вокруг X) и в данных вида
   поставить `frame: 'identity'` (пропуск эвристики осей — обязателен для
   ракет и всего, что не рыба, у них габаритный разбор врёт). Проверка ориентации —
   смотровая `/tools/model-view.html?url=…` (4 ракурса с осями).
3. Добавить вид: рыбы пака — в `assets/models/pack/pack.json`; ВСЕ виды с
   листами — в `SPECIES` в `tools/make-coloring.js` И в `tools/model-sources.json`
   (его читает silhouettes.html). Поля: `world`, `projection` (side/top/front),
   `model`, `frame`, `lengthAxis: 'y'` для гуманоидов (len = рост).

   ┌ ТОЛЬКО ДОБАВЛЯТЬ В КОНЕЦ SPECIES. Вставка/перестановка/удаление сдвигает ┐
   │ коды угловых меток последующих видов — все напечатанные листы умирают.   │
   └ Страхует tools/codes.lock.json: при сдвиге генератор откажется работать. ┘

4. Локально `PORT=8300 node server.js`, затем снять контуры headless-браузером
   (скрипт-образец: puppeteer-core + Edge, открывает `/tools/silhouettes.html`,
   ждёт `window.SIL_DONE`, сохраняет `window.SIL` → `tools/contours.json`,
   `window.SIL_INNER` → `tools/inner-fins.json`)
5. `node tools/make-coloring.js` — перегенерирует SVG-листы и `assets/coloring/manifest.json`.
   После — `git diff`: старые SVG обязаны остаться байт-в-байт.
6. Прогнать `/tools/test-capture.html` и `/tools/test-capture.html?xmas` тем же способом (`window.TEST_RESULT`) — должно быть 0 провалов; ещё `node --test tools/space.test.js tools/forest.test.js tools/dino.test.js`
7. `node tools/make-pdf.js` — пересобрать PDF для кнопки «Скачать PDF» (`assets/pdf/`);
   `--only=forest,dino` — только названные миры, их листы и общий файл
   (PDF лежат в git, остальные незачем перезаписывать)
8. Атрибуцию новых моделей — в `CREDITS.md`.

`tools/silhouettes.html`: модели без скелета (goldfish, barramundi) ориентируются
габаритным эвристиком (`boundsFrame`), как в `assets/fish-glb.js`; виды с
`frame: 'identity'` не ориентируются вовсе; проекция листа (side/top/front)
задаётся в `tools/model-sources.json` — та же таблица осей, что в
`assets/painted-uv.js`.
