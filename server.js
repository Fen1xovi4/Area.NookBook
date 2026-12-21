// Сервер игры «009 aqua»: статика проекта + API аквариумов.
// Без зависимостей: node server.js → http://localhost:8000
//
// Аквариумов много, каждый живёт своей жизнью в data/tanks/<id>/.
// Регистрации нет; список своих аквариумов браузер держит в localStorage.
//
// Доступа два уровня:
//   ссылка (код из 10 знаков) — смотреть, кормить, добавлять рыбок, менять фон;
//   пароль                    — необратимое: удаление рыбок и аквариума,
//                               смена имени. Пароль клиент присылает в
//                               заголовке X-Tank-Pass, на сервере от него
//                               хранится только scrypt-хеш.
//
// Страницы:
//   /                     — список своих пространств
//   /t/<id>               — сцена: аквариум, космос или ёлка — по
//                           полю world из meta (нет поля = аквариум)
//   /t/<id>/admin         — управление
//   /t/<id>/capture       — съёмка листа с телефона
//   /print.html           — раскраски (общие для всех)
//
// Общее для всех пространств:
//   POST   /api/tanks {name, password?, world?} — создать → {id, name, created, world, password};
//                           world: aquarium (по умолчанию) | space | xmas | forest | dino,
//                           выбирается один раз и не меняется
//   GET    /api/pack                  — покупные модели рыб [{name, title, url}]
//
// Внутри аквариума, префикс /api/t/<id>. Помеченные 🔒 требуют заголовок
// X-Tank-Pass с паролем аквариума:
//   GET    …/meta                     — {id, name, created, locked, world, fishCount, preview, backgroundUrl}
//   POST   …/auth {password}          — проверить пароль
//   POST   …/password {password}   🔒 — сменить пароль
//   POST   …/preview {image}          — снимок сцены для карточки на главной
//   PATCH  …/meta {name}           🔒 — переименовать; у ёлки ещё carriers, round, carriersFrom
//   DELETE …                       🔒 — удалить аквариум целиком (в data/trash-tanks)
//   GET    …/fish                     — список рыбок [{id, kind, created}]
//   GET    …/fish/<fid>/texture.png   — текстура рыбки
//   GET    …/fish/<fid>/face.jpg      — космос: фото пилота в иллюминаторе
//   POST   …/fish/<fid>/face {image}  — поставить фото (dataURL jpeg, пароль)
//   DELETE …/fish/<fid>/face          — убрать фото (пароль)
//   POST   …/fish/<fid>/face-ticket 🔒 — билет на 15 минут: с ним (?k=…) фото
//                                       ставит телефон без пароля (QR)
//   POST   …/fish {kind, texture, size?} — добавить раскрашенную (dataURL png/jpeg)
//   POST   …/fish {type:'pack',model} — добавить покупную из пака
//   POST   …/fish {…, carrierFish:{kind,texture}} — ёлка: игрушка и рыбка, которая её несёт
//   GET    …/carriers                 — ёлка: рыбки-носильщики из аквариумов хозяина [{id, kind}]
//   GET    …/carriers/<токен>/texture.png
//   GET    …/carriers/config       🔒 — какие аквариумы отмечены
//   PATCH  …/fish/<fid> {name}     🔒 — имя модели (до 24 знаков, пустое — убрать)
//   DELETE …/fish/<fid>            🔒 — удалить одну рыбку
//   DELETE …/fish                  🔒 — очистить аквариум
//   GET    …/settings                 — настройки сцены + метки событий
//   GET    …/events                   — поток событий (SSE): settings и fish при изменении
//   POST   …/settings {…}             — изменить настройки (фон)
//   POST   …/feed                     — покормить
//   GET    …/backgrounds              — фоны [{name, url, custom}]
//   POST   …/backgrounds {image}      — загрузить свой фон
//   DELETE …/backgrounds/<name>       — удалить свой фон (встроенные защищены)
//
// Пароль стережёт только необратимое: удаление рыбок и аквариума, смену
// имени и самого пароля. Добавить рыбку, покормить и сменить фон может любой,
// у кого есть ссылка: ребёнок открывает съёмку с телефона, и требовать там
// пароль — значит убить всю затею, а испортить этим ничего нельзя.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8000;
const MAX_BODY = 12 * 1024 * 1024;

// ── пределы ────────────────────────────────────────────────────────────────
// Дома они не нужны: рыбок заводит ребёнок, а не бот. В интернете нужны:
// завести аквариум и налить в него картинок может кто угодно со ссылкой —
// это осознанное решение (ребёнок снимает лист с телефона, пароля у него
// нет), но диск от него надо чем-то прикрыть.
//
// Числа с запасом на семью и меняются переменными окружения.
const LIMITS = {
  tanks: Number(process.env.AQUA_MAX_TANKS) || 200,          // всего аквариумов
  tanksPerHour: Number(process.env.AQUA_TANKS_PER_HOUR) || 5, // с одного адреса
  fish: Number(process.env.AQUA_MAX_FISH) || 40,             // рыбок в аквариуме
  toys: Number(process.env.AQUA_MAX_TOYS) || 150,            // игрушек на ёлке
  backgrounds: Number(process.env.AQUA_MAX_BG) || 8,         // своих фонов
  fishBytes: 3 * 1024 * 1024,                                // картинка рыбки
  bgBytes: 6 * 1024 * 1024,                                  // картинка фона
  faceBytes: 300 * 1024,                                     // фото пилота (космос)
  dataMB: Number(process.env.AQUA_MAX_DATA_MB) || 2048       // вся папка data
};

// Адрес клиента: за обратным прокси настоящий приходит в X-Forwarded-For,
// напрямую — в сокете. Ключ нужен только для счётчика, точность не важна.
function clientKey(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || '?';
}

// Сколько занимает data. Обход папки когда-то был дешёвым, но растёт вместе
// с ней: на десяти тысячах аквариумов это 41 000 папок и 147 000 файлов —
// девять-двенадцать секунд, и всё это время синхронный обход держит event
// loop. Раз в минуту, как было заведено, он съедал шестую часть ядра и ронял
// каждый двадцатый запрос в десятисекундное ожидание.
//
// Поэтому считаем иначе: полный обход раз в сутки и асинхронный — между
// файлами сервер успевает отвечать. В промежутке счётчик ведут сами записи,
// и уехать ему почти неоткуда: и запись, и удаление идут через writeData() и
// removeData(), а окончательная чистка корзины дёргает обход сама. Непокрытой
// остаётся ровно одна дорога — правка файлов руками, мимо сервера.
//
// Раньше обход шёл раз в час. На нынешних объёмах он длится минут девять, то
// есть сервер тратил три с половиной часа процессора в сутки, страхуясь от
// ручных правок. У потолка, впрочем, цена ошибки другая: завышенный счётчик
// там означает «места нет» живому человеку при живом диске. Поэтому рядом с
// лимитом обход снова частый, а перед первым отказом счётчик обязан
// подтвердиться — см. diskFull().
const DATA_RESCAN_MS = 24 * 60 * 60 * 1000;
const DATA_NEAR_FULL = 0.9;                    // доля лимита, после которой считаем чаще
const DATA_NEAR_RESCAN_MS = 60 * 60 * 1000;    // как часто пересчитывать у потолка
const DATA_GRACE_MS = 30 * 60 * 1000;          // сколько ждать подтверждения перед отказом
let dataSize = { bytes: 0, at: 0 };
let scanAdded = null;   // не null, пока идёт обход: прибавки за это время
let fullSince = 0;      // когда счётчик впервые перевалил лимит; 0 — не переваливал

function addDataBytes(delta) {
  dataSize.bytes += delta;
  if (scanAdded !== null) { scanAdded += delta; return; }
  // Подошли к потолку — возвращаемся к частому пересчёту: здесь ошибка
  // счётчика стоит отказа, а не лишнего гигабайта.
  if (dataSize.bytes > LIMITS.dataMB * 1024 * 1024 * DATA_NEAR_FULL
      && Date.now() - dataSize.at > DATA_NEAR_RESCAN_MS) rescanData();
}

async function walkBytes(dir) {
  let items = [];
  try { items = await fs.promises.readdir(dir, { withFileTypes: true }); }
  catch (e) { return 0; }
  let total = 0;
  for (const it of items) {
    const full = path.join(dir, it.name);
    if (it.isDirectory()) total += await walkBytes(full);
    else {
      try { total += (await fs.promises.stat(full)).size; }
      catch (e) { /* исчез — и ладно */ }
    }
  }
  return total;
}

// Первые полминуты после старта счётчик ещё нулевой и лимит не срабатывает.
// Это сознательно: отказывать всем, пока считаем, хуже, чем пропустить
// несколько картинок сверх лимита.
function rescanData() {
  if (scanAdded !== null) return;   // обход уже идёт
  scanAdded = 0;
  walkBytes(path.join(ROOT, 'data')).then((total) => {
    // Записи, случившиеся во время обхода, могли в него не попасть —
    // возвращаем их. Что-то посчитается дважды, но лишний байт безопаснее
    // недостающего.
    dataSize = { bytes: total + scanAdded, at: Date.now() };
  }).catch(() => { /* обход не задался — живём по прежнему числу */ })
    .finally(() => { scanAdded = null; });
}

// Писать в data только через это, иначе счётчик разъедется. Перезапись
// считается по разнице: preview.jpg переписывается каждые несколько секунд,
// и от полного размера счётчик пух бы на пустом месте.
function writeData(file, data) {
  let was = 0;
  try { was = fs.statSync(file).size; } catch (e) { /* файла ещё не было */ }
  fs.writeFileSync(file, data);
  addDataBytes(Buffer.byteLength(data) - was);
}

function removeData(file) {
  let was = 0;
  try { was = fs.statSync(file).size; } catch (e) { /* уже нет */ }
  fs.unlinkSync(file);
  addDataBytes(-was);
}

function dataBytes() {
  return dataSize.bytes;
}

// Счётчик ведут сами записи, и уехать ему почти неоткуда — но это «почти»
// стоит дорого: завысив, сервер ответит «места нет» человеку, который только
// что нарисовал рыбку, при том что диск свободен. Поэтому первый отказ на
// веру не выдаём — запускаем обход и пропускаем запись, пока он не подтвердит
// цифру. За девять минут обхода набежит десяток мегабайт, это несравнимо
// дешевле ложного отказа. Если обход почему-то не доходит до конца, через
// DATA_GRACE_MS отказываем всё равно: переполнить диск хуже.
function diskFull() {
  if (dataBytes() <= LIMITS.dataMB * 1024 * 1024) { fullSince = 0; return false; }
  if (!fullSince) { fullSince = Date.now(); rescanData(); return false; }
  if (dataSize.at > fullSince) return true;                    // обход подтвердил
  if (Date.now() - fullSince > DATA_GRACE_MS) return true;     // обход не задался
  rescanData();
  return false;
}

function tanksCount() {
  try { return fs.readdirSync(TANKS).length; } catch (e) { return 0; }
}

// Картинка приезжает строкой dataURL: раскодированный размер — три четверти
// от неё, проверять его до записи дешевле, чем писать и удалять.
function tooHeavy(dataUrl, limit) {
  return Math.ceil(String(dataUrl).length * 0.75) > limit;
}

const TANKS = path.join(ROOT, 'data', 'tanks');
const TANKS_TRASH = path.join(ROOT, 'data', 'trash-tanks');

// Встроенные фоны общие для всех аквариумов и удалению не подлежат.
// Загруженные лежат внутри своего аквариума.
const BG_DIR = path.join(ROOT, 'assets', 'backgrounds');

fs.mkdirSync(TANKS, { recursive: true });

// ── идентификаторы аквариумов ──────────────────────────────────────────────
// Алфавит без похожих знаков: нет 0/O, 1/l/I. 31^10 ≈ 8·10^14 — перебором
// не берётся, но остаётся читаемым и произносимым вслух.
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const TANK_ID_RE = /^[abcdefghjkmnpqrstuvwxyz23456789]{10}$/;

function newTankId() {
  const bytes = require('crypto').randomBytes(10);
  let s = '';
  for (let i = 0; i < 10; i++) s += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  return TANK_ID_RE.test(s) ? s : newTankId();
}

// Все пути аквариума в одном месте: дальше по коду никто не склеивает их руками.
function tank(id) {
  const dir = path.join(TANKS, id);
  return {
    id,
    dir,
    meta: path.join(dir, 'meta.json'),
    settings: path.join(dir, 'settings.json'),
    preview: path.join(dir, 'preview.jpg'),
    fish: path.join(dir, 'fish'),
    trash: path.join(dir, 'trash'),
    backgrounds: path.join(dir, 'backgrounds')
  };
}

// Папки создаём лениво, перед первой записью: аквариум, в который ничего
// не положили, не должен оставлять следов на диске.
function ensureTank(t) {
  fs.mkdirSync(t.fish, { recursive: true });
  fs.mkdirSync(t.trash, { recursive: true });
  fs.mkdirSync(t.backgrounds, { recursive: true });
}

function readMeta(t) {
  try { return JSON.parse(fs.readFileSync(t.meta, 'utf8')); }
  catch (e) { return { id: t.id, name: 'Аквариум', created: null }; }
}

// Наружу отдаём без соли и хеша: в meta.json они соседи имени, а в ответе
// им делать нечего. locked — есть ли у аквариума пароль вообще.
function publicMeta(m) {
  const pub = { id: m.id, name: m.name, created: m.created, locked: !!m.hash, world: worldOf(m) };
  // Ёлка: кто приносит игрушки и водят ли хоровод. Отмеченные аквариумы
  // (carriersFrom) сюда не входят: это коды доступа, их видит только хозяин.
  if (pub.world === 'xmas') {
    pub.carriers = CARRIER_MODES.includes(m.carriers) ? m.carriers : 'festive';
    pub.round = m.round !== false;
  }
  return pub;
}

// ── миры ───────────────────────────────────────────────────────────────────
// Тип пространства выбирается при создании и больше не меняется. Старые
// meta.json поля world не имеют — они аквариумы, как и всё, что было до миров.
const WORLDS = ['aquarium', 'space', 'xmas', 'forest', 'dino'];

// Сад и футбол из игры убраны (2026-12). Их пространства уезжают в корзину
// при старте, как при обычном удалении: иначе worldOf() счёл бы их
// аквариумами и показал бы бабочек и игроков среди рыб.
const RETIRED_WORLDS = ['garden', 'football'];

// ── ёлка ───────────────────────────────────────────────────────────────────
// Игрушки на ёлке — те же записи, что рыбки в аквариуме: kind — вид листа из
// assets/xmas/manifest.json, рядом texture. Носят их праздничные герои
// ('festive'), рыбки из аквариумов хозяина ('mine') или никто ('none').
const CARRIER_MODES = ['festive', 'mine', 'none'];
const CARRIERS_MAX = 5;      // столько аквариумов можно отметить (и в admin.html)

// Код аквариума — это доступ к нему, а ссылку на ёлку раздают всем. Поэтому
// экран получает не «аквариум + рыбка», а токен, из которого код не достать.
function carrierFish(t) {
  const m = readMeta(t);
  const out = [];
  if (worldOf(m) !== 'xmas' || m.carriers !== 'mine') return out;
  for (const id of m.carriersFrom || []) {
    const from = tank(id);
    if (!fs.existsSync(from.meta)) continue;            // аквариум удалили
    for (const f of JSON.parse(fishPayload(from).body)) {
      if (f.type === 'pack' || !f.kind) continue;       // носят только нарисованные
      const token = crypto.createHmac('sha256', String(m.salt || t.id))
        .update(id + '/' + f.id).digest('hex').slice(0, 20);
      out.push({ token, kind: f.kind, file: path.join(from.fish, f.id + '.png') });
    }
  }
  return out;
}

// Отметить можно только существующий аквариум с рыбками.
function cleanCarriersFrom(list, selfId) {
  return [...new Set(Array.isArray(list) ? list : [])]
    .filter((id) => typeof id === 'string' && TANK_ID_RE.test(id) && id !== selfId &&
      fs.existsSync(tank(id).meta) && worldOf(readMeta(tank(id))) === 'aquarium')
    .slice(0, CARRIERS_MAX);
}

function worldOf(m) {
  return WORLDS.includes(m && m.world) ? m.world : 'aquarium';
}

// ── пак покупных моделей ───────────────────────────────────────────────────
// Список общий для всех аквариумов и лежит в assets/models/pack/pack.json,
// который собирает tools/convert-pack.ps1. Читаем с диска каждый раз: пак
// меняется только при пересборке, а кэш пришлось бы сбрасывать руками.
const PACK_FILE = path.join(ROOT, 'assets', 'models', 'pack', 'pack.json');

// Виды, у которых есть лист раскраски. Список один на весь проект —
// манифест раскрасок; дублировать его тут нельзя, иначе однажды разойдётся.
const SHEET_FILE = path.join(ROOT, 'assets', 'coloring', 'manifest.json');

function manifestFish() {
  try {
    const m = JSON.parse(fs.readFileSync(SHEET_FILE, 'utf8').replace(/^﻿/, ''));
    return m.fish || [];
  } catch (e) { return []; }
}

function sheetKinds() {
  return new Set(manifestFish().map((f) => f.name));
}

// «Готовые» обитатели неаквариумных миров: у них нет купленного пака,
// зато у каждого вида манифеста есть модель со своей заводской текстурой.
function worldSpecies(world) {
  return manifestFish().filter((f) => (f.world || 'aquarium') === world);
}

function listPack() {
  try {
    const raw = fs.readFileSync(PACK_FILE, 'utf8').replace(/^﻿/, '');
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    // sheet — есть ли у вида лист раскраски. Меню аквариума показывает только
    // такие: «готовая рыбка» должна быть той же, какую можно раскрасить.
    // Остальные из списка не убираем: на них ссылаются рыбки, запущенные
    // раньше, и без них они пропали бы из аквариума.
    const kinds = sheetKinds();
    return list.map((m) => Object.assign({}, m, { sheet: kinds.has(m.name) }));
  } catch (e) { return []; }
}

// ── события ────────────────────────────────────────────────────────────────
// Кормление — мгновенное событие, а не настройка: живёт в памяти и по
// аквариумам разложено отдельно, чтобы корм в одном не сыпался в другом.
// Перезапуск его сбрасывает, и это правильно: событие длится секунды.
//
// Здесь же счётчик неудачных паролей: он тоже про «прямо сейчас» и тоже
// не переживает перезапуск.
// Сколько аквариумов завели с адреса за последний час. Память, а не диск:
// перезапуск сбрасывает — и пусть, это защита от скуки, а не от осады.
const newTanks = new Map();
function allowNewTank(key) {
  const hour = 60 * 60 * 1000;
  const now = Date.now();
  const fresh = (newTanks.get(key) || []).filter((t) => now - t < hour);
  if (fresh.length >= LIMITS.tanksPerHour) { newTanks.set(key, fresh); return false; }
  fresh.push(now);
  newTanks.set(key, fresh);
  if (newTanks.size > 5000) newTanks.clear();     // не растём без края
  return true;
}

const events = new Map();
function tankEvents(id) {
  if (!events.has(id)) events.set(id, { feedAt: 0, fails: 0, blockUntil: 0 });
  return events.get(id);
}

// ── пин для телевизора ─────────────────────────────────────────────────────
// Пять цифр вместо кода из десяти знаков: их набирают пультом за секунды.
// Пин живёт в памяти и умирает через пять минут — переживать перезапуск
// ему незачем. Даёт ровно то же, что и код (смотреть, добавить рыбку),
// поэтому даже угаданный пин не открывает ничего сверх ссылки, которую
// и так раздают. Управление как было под паролем, так и осталось.
const PIN_TTL = 5 * 60 * 1000;
const PIN_MAX = 500;          // потолок живых пинов: пул всего из 90 000 цифр
const PIN_PER_HOUR = 30;      // новых пинов с одного адреса в час
const pins = new Map();       // пин → { id, expires }
const newPins = new Map();    // адрес → времена выдач
const pinMiss = new Map();    // адрес → { fails, blockUntil } — душит перебор

// Космос: билет на фото пилота. Управление моделями открыто паролем на большом
// экране, а камера — в телефоне. Экран (с паролем) берёт билет и показывает
// его QR-кодом; телефон по билету может поставить фото одной этой модели, не
// зная пароля. Живёт недолго и только в памяти.
const FACE_TTL = 15 * 60 * 1000;
const FACE_TICKETS_MAX = 2000;
const faceTickets = new Map();   // билет → { tank, fid, expires }

function newFaceTicket(tankId, fid) {
  const now = Date.now();
  for (const [k, v] of faceTickets) if (v.expires <= now) faceTickets.delete(k);
  if (faceTickets.size >= FACE_TICKETS_MAX) faceTickets.delete(faceTickets.keys().next().value);
  const ticket = crypto.randomBytes(12).toString('hex');
  faceTickets.set(ticket, { tank: tankId, fid, expires: now + FACE_TTL });
  return ticket;
}

function faceTicketOk(ticket, tankId, fid) {
  const v = typeof ticket === 'string' ? faceTickets.get(ticket) : null;
  return !!v && v.expires > Date.now() && v.tank === tankId && v.fid === fid;
}

function sweepPins() {
  const now = Date.now();
  for (const [pin, v] of pins) if (v.expires <= now) pins.delete(pin);
}

function allowNewPin(key) {
  const hour = 60 * 60 * 1000;
  const now = Date.now();
  const fresh = (newPins.get(key) || []).filter((t) => now - t < hour);
  if (fresh.length >= PIN_PER_HOUR) { newPins.set(key, fresh); return false; }
  fresh.push(now);
  newPins.set(key, fresh);
  if (newPins.size > 5000) newPins.clear();
  return true;
}

function makePin(id) {
  sweepPins();
  // Один живой пин на аквариум: повторное нажатие показывает те же цифры,
  // а не съедает новую комбинацию из небольшого пула.
  for (const [pin, v] of pins) {
    if (v.id === id) return { pin, ttl: v.expires - Date.now() };
  }
  if (pins.size >= PIN_MAX) return null;
  for (let i = 0; i < 50; i++) {
    const pin = String(crypto.randomInt(10000, 100000));   // без ведущего нуля
    if (!pins.has(pin)) {
      pins.set(pin, { id, expires: Date.now() + PIN_TTL });
      return { pin, ttl: PIN_TTL };
    }
  }
  return null;
}

function pinMissFor(key) {
  let ev = pinMiss.get(key);
  if (!ev) {
    if (pinMiss.size > 5000) pinMiss.clear();
    ev = { fails: 0, blockUntil: 0 };
    pinMiss.set(key, ev);
  }
  return ev;
}

// ── пароль аквариума ───────────────────────────────────────────────────────
// Два уровня доступа. Ссылка (она же код из 10 знаков) даёт смотреть: её
// отправляют ребёнку, бабушке, вешают на телевизор. Пароль даёт управлять:
// переименовать, сменить фон, удалить рыбок или весь аквариум.
//
// Почему код остался длинным. Он и есть защита от перебора: 31^10 ≈ 8·10^14
// вариантов, при тысяче запросов в секунду перебор занял бы десятки тысяч
// лет. Пятизначный код (100 000 вариантов) кончился бы за минуты, и чужие
// детские рисунки читал бы любой желающий — короткий код удобен, но
// защищать им нечего.
//
// На диске пароля нет: только соль и scrypt-хеш от него. Клиент присылает
// пароль в заголовке при каждой правке — сеть тут домашняя, без TLS,
// но и хранить на сервере нечего.
const crypto = require('crypto');

function makePass() {
  // Шесть цифр: диктуется по телефону, набирается на пульте телевизора.
  // Против перебора работает не длина, а задержка после промахов.
  return String(crypto.randomInt(100000, 1000000));
}

function hashPass(pass, salt) {
  return crypto.scryptSync(String(pass), salt, 32).toString('hex');
}

function samePass(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Промахи считаем на аквариум, а не на адрес: адресов у желающего много,
// аквариум — один. После пяти промахов пауза, дальше она удваивается.
const FAILS_FREE = 5;
const BLOCK_BASE = 20 * 1000;
const BLOCK_MAX = 10 * 60 * 1000;

function blockedFor(ev) {
  return Math.max(0, ev.blockUntil - Date.now());
}

function noteFail(ev) {
  ev.fails++;
  if (ev.fails > FAILS_FREE) {
    const n = ev.fails - FAILS_FREE - 1;
    ev.blockUntil = Date.now() + Math.min(BLOCK_BASE * Math.pow(2, n), BLOCK_MAX);
  }
}

// Пароль верный? Аквариумы, заведённые до паролей, остаются открытыми:
// запереть их задним числом — значит отобрать доступ у хозяина, который
// пароля никогда не видел. Админка предложит ему задать пароль сама.
function checkPass(t, ev, given) {
  const m = readMeta(t);
  if (!m.hash) return 'open';
  if (blockedFor(ev)) return 'blocked';
  if (given && samePass(hashPass(given, m.salt), m.hash)) { ev.fails = 0; ev.blockUntil = 0; return 'ok'; }
  noteFail(ev);
  return 'no';
}

function authed(req, t, ev) {
  const r = checkPass(t, ev, req.headers['x-tank-pass']);
  return r === 'open' || r === 'ok';
}

// Ответ на попытку изменить что-то без пароля. Пауза после серии промахов
// отдаётся честно: клиенту есть что показать человеку.
function denied(res, t, ev) {
  const wait = blockedFor(ev);
  if (wait) {
    return send(res, 429, JSON.stringify({ error: 'слишком много попыток', retryAfter: Math.ceil(wait / 1000) }));
  }
  send(res, 401, '{"error":"нужен пароль аквариума"}');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon'
};

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

// Опросы отличаются от прочего API тем, что ответ почти всегда прежний. ETag
// превращает повтор в 304 без тела, но для этого браузеру нужно право хранить
// ответ: no-store, как в send(), это запрещает. no-cache хранить разрешает и
// обязывает перепроверять — ровно то, что нужно.
function sendPoll(req, res, payload) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
    ETag: payload.etag
  };
  if (req.headers['if-none-match'] === payload.etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, headers);
  res.end(payload.body);
}

// Тело запроса с потолком: без него один POST кладёт сервер по памяти.
function readBody(req, res, onDone) {
  let body = '', size = 0, tooBig = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY) { tooBig = true; req.destroy(); return; }
    body += chunk;
  });
  req.on('end', () => {
    if (tooBig) return;
    try { onDone(body ? JSON.parse(body) : {}); }
    catch (e) { send(res, 400, JSON.stringify({ error: String(e.message || e) })); }
  });
}

// ── рыбки ──────────────────────────────────────────────────────────────────
function listFish(t) {
  try {
    return fs.readdirSync(t.fish)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try { return JSON.parse(fs.readFileSync(path.join(t.fish, f), 'utf8')); }
        catch (e) { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  } catch (e) { return []; }
}

// Удаление — это перенос в корзину аквариума: детский рисунок жалко терять
// из-за случайного клика. Вернуть рыбку = перенести пару файлов обратно.
// ── корзина ────────────────────────────────────────────────────────────────
// Удаление — перенос: ребёнок стирает рисунок случайно, и вернуть его должно
// быть можно. Но «вечная корзина» на публичном сервере превращается в склад
// чужих детских рисунков, которые человек считает удалёнными. Поэтому через
// TRASH_DAYS корзина чистится по-настоящему — ровно так, как обещано
// на странице «Правила и данные».
const TRASH_DAYS = Number(process.env.AQUA_TRASH_DAYS) || 30;

function purgeOld(dir, ttlMs) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return 0; }
  let gone = 0;
  const now = Date.now();
  for (const it of items) {
    const full = path.join(dir, it.name);
    try {
      if (now - fs.statSync(full).mtimeMs < ttlMs) continue;
      fs.rmSync(full, { recursive: true, force: true });
      gone++;
    } catch (e) { /* исчезло само — и ладно */ }
  }
  return gone;
}

function purgeTrash() {
  const ttl = TRASH_DAYS * 24 * 60 * 60 * 1000;
  let gone = purgeOld(TANKS_TRASH, ttl);
  for (const id of readDirNames(TANKS)) {
    gone += purgeOld(path.join(TANKS, id, 'trash'), ttl);
  }
  if (gone) {
    console.log(`корзина: удалено безвозвратно ${gone} шт. старше ${TRASH_DAYS} дней`);
    rescanData();   // только здесь data уменьшается мимо removeData()
  }
}

// Пространство целиком — в data/trash-tanks. Время папки ставим «сейчас»:
// purgeOld судит по mtime, а у переименованной папки он старый — без этого
// давно не менявшееся пространство стёрлось бы при первой же чистке.
function moveTankToTrash(t) {
  if (!fs.existsSync(t.dir)) return;
  fs.mkdirSync(TANKS_TRASH, { recursive: true });
  const dest = path.join(TANKS_TRASH, t.id + '-' + Date.now());
  fs.renameSync(t.dir, dest);
  try { const now = new Date(); fs.utimesSync(dest, now, now); } catch (e) { /* не критично */ }
}

function retireWorlds() {
  for (const id of readDirNames(TANKS)) {
    if (!TANK_ID_RE.test(id)) continue;
    const t = tank(id);
    const w = readMeta(t).world;
    if (!RETIRED_WORLDS.includes(w)) continue;
    try {
      moveTankToTrash(t);
      console.log(`- ${w} ${id} → в корзину: мир убран из игры`);
    } catch (e) { console.error(`не перенёс ${id}: ${e.message}`); }
  }
}

function readDirNames(dir) {
  try { return fs.readdirSync(dir); } catch (e) { return []; }
}

function trashFish(t, fid) {
  let n = 0;
  fs.mkdirSync(t.trash, { recursive: true });
  for (const ext of ['.json', '.png', '.face.jpg']) {
    const src = path.join(t.fish, fid + ext);
    if (fs.existsSync(src)) {
      fs.renameSync(src, path.join(t.trash, fid + ext));
      n++;
    }
  }
  return n;
}

// ── фоны ───────────────────────────────────────────────────────────────────
const IMG_RE = /\.(png|jpe?g|webp)$/i;
const UPLOAD_PREFIX = 'up-';
const isUpload = (name) => name.startsWith(UPLOAD_PREFIX);

function readDirSafe(dir) {
  try { return fs.readdirSync(dir).filter((f) => IMG_RE.test(f)).sort(); }
  catch (e) { return []; }
}

// Встроенные фоны делятся по мирам именем файла: space-* — космос,
// forest-* — лес, dino-* — динозавры (там это снимок варианта сцены: сама
// сцена узнаёт вариант по имени файла), остальное — аквариум (все старые фоны без префикса). Подводный риф
// в космосе и звёзды в аквариуме одинаково нелепы, поэтому чужие миры не видны
// ни в выборе админки, ни в randomBackground().
function builtinWorld(name) {
  const m = /^(space|forest|dino)-/.exec(name);
  return m ? m[1] : 'aquarium';
}

function builtinBackgrounds(world) {
  return readDirSafe(BG_DIR).filter((name) => builtinWorld(name) === world);
}

// Отдаём сразу с готовым URL: клиенту незачем знать, в какой папке лежит файл.
function listBackgrounds(t) {
  return [
    ...builtinBackgrounds(worldOf(readMeta(t))).map((name) => ({
      name, url: '/assets/backgrounds/' + name, custom: false
    })),
    ...readDirSafe(t.backgrounds).map((name) => ({
      name, url: '/data/tanks/' + t.id + '/backgrounds/' + name, custom: true
    }))
  ];
}

function backgroundUrl(t, name) {
  if (!name) return null;
  const found = listBackgrounds(t).find((b) => b.name === name);
  return found ? found.url : null;
}

// Фон в аквариуме есть всегда, поэтому нужен кто-то, кто его выберет:
// при создании аквариума, а ещё когда прежний фон удалили.
function randomBackground(world) {
  const list = builtinBackgrounds(world || 'aquarium');
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}

// ── настройки ──────────────────────────────────────────────────────────────
const DEFAULT_SETTINGS = { background: null };

function readSettings(t) {
  let s;
  try {
    s = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(fs.readFileSync(t.settings, 'utf8')));
  } catch (e) {
    s = Object.assign({}, DEFAULT_SETTINGS);
  }
  // Аквариум без фона — чёрная коробка, такого варианта у нас нет. Если фон
  // потерялся (старый аквариум, битое имя, фон чужого мира), выдаём случайный
  // из своего мира и запоминаем, иначе он менялся бы при каждом обращении.
  if (!backgroundUrl(t, s.background)) {
    const world = worldOf(readMeta(t));
    // Долины, созданные до появления фонов, остаются дневными, как были.
    s.background = world === 'dino' ? builtinBackgrounds(world)[0] || null : randomBackground(world);
    if (s.background) writeSettings(t, s);
  }
  return s;
}

function writeSettings(t, s) {
  ensureTank(t);
  writeData(t.settings, JSON.stringify(s));
}

// ── кэш опросов ────────────────────────────────────────────────────────────
// Аквариум висит на экране часами и каждые несколько секунд спрашивает одно и
// то же: кто в тебе живёт и какой фон. Содержимое при этом меняется раз в
// несколько минут, так что один и тот же ответ собирается сотни раз подряд —
// а стоит он дорого: для /fish это readdir плюс чтение и разбор каждого json,
// для /settings — чтение файла и два обхода папок с фонами, причём дважды,
// потому что backgroundUrl() зовётся и внутри readSettings, и в хендлере.
//
// Держим готовый ответ в памяти, а свежесть сверяем по mtime: у папки с
// рыбками и у самого settings.json. Это один statSync вместо сотни системных
// вызовов. Сверка выбрана вместо сброса кэша в местах записи нарочно: mtime
// папки меняется на любое создание, удаление и переименование внутри, поэтому
// так видны и правки, сделанные мимо сервера, прямо в файлах. Ручной сброс
// такого не заметил бы вовсе, и его пришлось бы помнить в каждом новом месте
// записи.
const CACHE_MAX = 2000;
const pollCache = new Map();

function cacheSlot(id) {
  let slot = pollCache.get(id);
  if (!slot) {
    // Аквариумов тысячи, а смотрят единицы: без предела карта росла бы на
    // каждый обход поисковика. Map помнит порядок вставки, так что лишним
    // оказывается самый давний — те, кого смотрят сейчас, остаются.
    if (pollCache.size >= CACHE_MAX) pollCache.delete(pollCache.keys().next().value);
    slot = {};
    pollCache.set(id, slot);
  }
  return slot;
}

function mtimeOf(file) {
  try { return fs.statSync(file).mtimeMs; } catch (e) { return 0; }
}

// Метка версии — время правки и длина ответа, как у статики ниже: считать хэш
// на каждый ответ дороже, чем его отдать.
function fishPayload(t) {
  const slot = cacheSlot(t.id);
  const at = mtimeOf(t.fish);
  if (!slot.fish || slot.fish.at !== at) {
    const body = JSON.stringify(listFish(t));
    slot.fish = { at, body, etag: `W/"f${Math.trunc(at).toString(36)}-${body.length.toString(36)}"` };
  }
  return slot.fish;
}

function settingsPayload(t, ev) {
  const slot = cacheSlot(t.id);
  if (!slot.settings || slot.settings.at !== mtimeOf(t.settings)) {
    const s = readSettings(t);
    // readSettings мог дописать потерянный фон — тогда файл уже другой, и
    // запомнить надо время после записи, иначе кэш протух бы сразу.
    slot.settings = {
      at: mtimeOf(t.settings),
      base: Object.assign({}, s, { backgroundUrl: backgroundUrl(t, s.background) })
    };
  }
  // Кормление живёт в памяти и меняется чаще настроек, поэтому в кэш не идёт.
  // Но в метку версии входит: иначе экран получил бы 304 и не заметил еды.
  const body = JSON.stringify(Object.assign({}, slot.settings.base, { feedAt: ev.feedAt }));
  const ver = Math.trunc(slot.settings.at).toString(36) + '-' + (ev.feedAt || 0).toString(36);
  return { body, etag: `W/"s${ver}"` };
}

// ── события: сервер сам сообщает экрану об изменениях ──────────────────────
// Даже с кэшем и 304 опросы оставались главной нагрузкой: экран спрашивал
// /settings каждые 3 с и /fish каждые 5 с, сотня открытых экранов — это
// 3–4 тысячи запросов в минуту, 97% всего трафика сервера, и каждый из них
// будил Traefik, node и писал строку в лог. Ответ при этом почти всегда
// «ничего не изменилось».
//
// Теперь экран открывает один поток GET …/events (Server-Sent Events) и
// молчит. Сервер присылает событие, когда что-то поменялось, и пустой
// комментарий-пинг раз в SUB_PING_MS, чтобы соединение не закрыли NAT и
// прокси по бездействию. Старые /settings и /fish остаются: это запасной
// путь для браузеров без EventSource и на случай, если потоку отказали.
//
// Об изменениях сервер узнаёт двумя путями. Быстрый — notify() в местах
// записи: корм и новая рыбка появляются на экране сразу. Надёжный — тик раз
// в SUB_TICK_MS по аквариумам с подписчиками: он сверяет те же mtime, что и
// кэш опросов, и потому видит правки мимо сервера (панель модерации правит
// файлы по ssh). Тик дёшев: один-два statSync на аквариум, и только на те,
// что сейчас кто-то смотрит.
//
// Пределы — от зацикленного клиента и от чужого любопытства: на аквариум и
// на всех. Сверх предела ответ 503, и клиент уходит в редкий опрос.
const SUB_PER_TANK = 50;
const SUB_TOTAL = 2000;
const SUB_TICK_MS = 2000;
const SUB_PING_MS = 25000;
const subscribers = new Map();   // id → { t, ev, set: Set<res>, fish: etag, settings: etag }
let subTotal = 0;

function sseWrite(res, event, payload) {
  res.write(`event: ${event}\nid: ${payload.etag}\ndata: ${payload.body}\n\n`);
}

// Рассылает подписчикам аквариума то, что изменилось с прошлой рассылки.
// Метка версии общая на аквариум, а не на клиента: все смотрят одно и то же,
// а новичок получает полный снимок при подключении.
function pushTank(sub) {
  if (!sub.set.size) return;
  // Аквариум могли убрать мимо сервера (панель модерации переносит папки по
  // ssh). Тогда потоки закрываем, а не собираем ответ: settingsPayload по
  // пути дописал бы фон и тем самым воскресил бы пустой аквариум.
  if (!fs.existsSync(sub.t.dir)) return dropSubscribers(sub.t.id);
  let fish, settings;
  try {
    fish = fishPayload(sub.t);
    settings = settingsPayload(sub.t, sub.ev);
  } catch (e) {
    return;   // не собрался ответ — попробуем на следующем тике
  }
  const changed = [];
  if (fish.etag !== sub.fish) { sub.fish = fish.etag; changed.push(['fish', fish]); }
  if (settings.etag !== sub.settings) { sub.settings = settings.etag; changed.push(['settings', settings]); }
  if (!changed.length) return;
  for (const res of sub.set) {
    for (const [event, payload] of changed) sseWrite(res, event, payload);
  }
}

function notify(t) {
  const sub = subscribers.get(t.id);
  if (sub) pushTank(sub);
}

// Аквариум удалили — потоки закрываем. Браузер переподключится, получит 404
// и по правилам EventSource больше пробовать не станет.
function dropSubscribers(id) {
  const sub = subscribers.get(id);
  if (!sub) return;
  subscribers.delete(id);
  const set = sub.set;
  sub.set = new Set();   // иначе обработчик close списал бы каждого второй раз
  for (const res of set) { subTotal--; res.end(); }
}

function subscribe(req, res, t, ev) {
  let sub = subscribers.get(t.id);
  if (subTotal >= SUB_TOTAL || (sub && sub.set.size >= SUB_PER_TANK)) {
    return send(res, 503, '{"error":"слишком много открытых экранов"}');
  }
  if (!sub) {
    sub = { t, ev, set: new Set(), fish: null, settings: null };
    subscribers.set(t.id, sub);
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    // Прокси с буферизацией ответа (nginx) держали бы события у себя до
    // конца потока, то есть навсегда. Traefik и так не буферизует.
    'X-Accel-Buffering': 'no'
  });
  if (res.socket) res.socket.setNoDelay(true);
  res.write(`retry: 5000\n\n`);
  // Снимок — всегда, даже если у аквариума ничего не менялось: экран только
  // что открылся или переподключился и не знает текущего состояния.
  const fish = fishPayload(t), settings = settingsPayload(t, ev);
  sub.fish = fish.etag; sub.settings = settings.etag;
  sseWrite(res, 'settings', settings);
  sseWrite(res, 'fish', fish);

  sub.set.add(res); subTotal++;
  res.on('error', () => {});   // клиент оборвал связь на полуслове — это не авария
  req.on('close', () => {
    if (!sub.set.delete(res)) return;
    subTotal--;
    if (!sub.set.size) subscribers.delete(t.id);
  });
}

setInterval(() => { for (const sub of subscribers.values()) pushTank(sub); }, SUB_TICK_MS).unref();
setInterval(() => {
  for (const sub of subscribers.values()) for (const res of sub.set) res.write(': ping\n\n');
}, SUB_PING_MS).unref();

// ── API внутри аквариума ───────────────────────────────────────────────────
function handleTankApi(req, res, t, url) {
  // Аквариум заводится только явно, через POST /api/tanks. Значит нет папки —
  // нет аквариума: либо код выдуман, либо аквариум удалили. Отвечать «пусто»
  // тут нельзя — главная по этому 404 вычищает призраков из своего списка,
  // а запись оживила бы удалённый аквариум со старой вкладки на телефоне.
  if (!fs.existsSync(t.dir)) return send(res, 404, '{"error":"нет такого аквариума"}');

  const ev = tankEvents(t.id);

  if (req.method === 'GET' && url === '/meta') {
    const s = readSettings(t);
    let preview = null;
    try {
      // Метка времени в адресе: без неё браузер показывал бы вчерашний
      // снимок из кэша, а он меняется при каждой правке аквариума.
      preview = '/data/tanks/' + t.id + '/preview.jpg?v=' + fs.statSync(t.preview).mtimeMs;
    } catch (e) { /* снимка ещё нет */ }
    return send(res, 200, JSON.stringify(Object.assign(publicMeta(readMeta(t)), {
      fishCount: listFish(t).length,
      preview: preview,
      // Запасная картинка для карточки, пока снимка нет: фон доступен всегда,
      // а снимок появляется только когда аквариум кто-то открыл.
      backgroundUrl: backgroundUrl(t, s.background)
    })));
  }

  // Снимок сцены для карточки на главной. Присылает сама сцена, когда
  // в аквариуме что-то изменилось.
  if (req.method === 'POST' && url === '/preview') {
    if (diskFull()) return send(res, 507, '{"error":"на сервере кончилось место"}');
    return readBody(req, res, (data) => {
      const m = /^data:image\/jpeg;base64,/.exec(data.image || '');
      if (!m) return send(res, 400, '{"error":"нужен image: dataURL jpeg"}');
      const buf = Buffer.from(data.image.slice(m[0].length), 'base64');
      if (!buf.length) return send(res, 400, '{"error":"пустой снимок"}');
      ensureTank(t);
      writeData(t.preview, buf);
      send(res, 200, JSON.stringify({ ok: true, bytes: buf.length }));
    });
  }

  // Проверка пароля. Отдельная ручка нужна затем, чтобы админка спрашивала
  // пароль один раз на входе, а не выясняла его правильность на первой же
  // попытке что-нибудь удалить.
  if (req.method === 'POST' && url === '/auth') {
    return readBody(req, res, (data) => {
      const r = checkPass(t, ev, data.password);
      if (r !== 'ok' && r !== 'open') return denied(res, t, ev);
      send(res, 200, JSON.stringify({ ok: true, locked: r === 'ok' }));
    });
  }

  // Смена пароля — и способ завести его аквариуму, оставшемуся с тех пор,
  // когда паролей не было: там authed() пропускает всех.
  if (req.method === 'POST' && url === '/password') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    return readBody(req, res, (data) => {
      const pass = String(data.password || '').trim();
      if (pass.length < 4) return send(res, 400, '{"error":"пароль от 4 знаков"}');
      const meta = readMeta(t);
      meta.salt = crypto.randomBytes(16).toString('hex');
      meta.hash = hashPass(pass, meta.salt);
      ensureTank(t);
      writeData(t.meta, JSON.stringify(meta));
      console.log(`пароль аквариума ${t.id} изменён`);
      send(res, 200, JSON.stringify({ ok: true }));
    });
  }

  if (req.method === 'PATCH' && url === '/meta') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    return readBody(req, res, (data) => {
      const meta = readMeta(t);
      meta.name = String(data.name || '').trim().slice(0, 60) || meta.name;
      const xmas = worldOf(meta) === 'xmas';
      if (xmas) {
        if (CARRIER_MODES.includes(data.carriers)) meta.carriers = data.carriers;
        if (typeof data.round === 'boolean') meta.round = data.round;
        if (Array.isArray(data.carriersFrom)) meta.carriersFrom = cleanCarriersFrom(data.carriersFrom, t.id);
      }
      ensureTank(t);
      writeData(t.meta, JSON.stringify(meta));
      const out = publicMeta(meta);
      if (xmas) out.carriersFrom = meta.carriersFrom || [];   // сюда доходит только хозяин
      send(res, 200, JSON.stringify(out));
    });
  }

  // Удаление аквариума — тоже перенос, а не стирание: внутри детские рисунки.
  if (req.method === 'DELETE' && url === '/') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    moveTankToTrash(t);
    dropSubscribers(t.id);
    events.delete(t.id);
    pollCache.delete(t.id);
    console.log(`- аквариум ${t.id} → в корзину (data/trash-tanks)`);
    return send(res, 200, '{"ok":true}');
  }

  if (req.method === 'GET' && url === '/events') {
    return subscribe(req, res, t, ev);
  }

  if (req.method === 'GET' && url === '/carriers') {
    return send(res, 200, JSON.stringify(carrierFish(t).map((f) => ({ id: f.token, kind: f.kind }))));
  }

  if (req.method === 'GET' && url === '/carriers/config') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    return send(res, 200, JSON.stringify({ carriersFrom: readMeta(t).carriersFrom || [] }));
  }

  const carMatch = url.match(/^\/carriers\/([0-9a-f]{20})\/texture\.png$/);
  if (req.method === 'GET' && carMatch) {
    const f = carrierFish(t).find((x) => x.token === carMatch[1]);
    if (!f || !fs.existsSync(f.file)) return send(res, 404, '{"error":"not found"}');
    return send(res, 200, fs.readFileSync(f.file), 'image/png');
  }

  if (req.method === 'GET' && url === '/fish') {
    return sendPoll(req, res, fishPayload(t));
  }

  const texMatch = url.match(/^\/fish\/([a-z0-9-]+)\/texture\.png$/);
  if (req.method === 'GET' && texMatch) {
    const file = path.join(t.fish, texMatch[1] + '.png');
    if (!fs.existsSync(file)) return send(res, 404, '{"error":"not found"}');
    return send(res, 200, fs.readFileSync(file), 'image/png');
  }

  // Космос: фото пилота в иллюминаторе корабля. Лежит рядом с записью как
  // <id>.face.jpg, в записи — face: метка времени (она же версия картинки
  // для экрана). Менять и убирать фото можно только с паролем, как удалять.
  const faceMatch = url.match(/^\/fish\/([a-z0-9-]+)\/face(\.jpg)?$/);
  if (faceMatch && req.method === 'GET' && faceMatch[2]) {
    const file = path.join(t.fish, faceMatch[1] + '.face.jpg');
    if (!fs.existsSync(file)) return send(res, 404, '{"error":"not found"}');
    return send(res, 200, fs.readFileSync(file), 'image/jpeg');
  }
  const ticketMatch = url.match(/^\/fish\/([a-z0-9-]+)\/face-ticket$/);
  if (ticketMatch && req.method === 'POST') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    if (!fs.existsSync(path.join(t.fish, ticketMatch[1] + '.json'))) return send(res, 404, '{"error":"not found"}');
    return send(res, 200, JSON.stringify({ ticket: newFaceTicket(t.id, ticketMatch[1]), ttl: FACE_TTL / 1000 }));
  }
  if (faceMatch && !faceMatch[2] && (req.method === 'POST' || req.method === 'DELETE')) {
    // Телефон приходит с билетом в адресе (?k=…), без пароля. Пароль
    // проверяем, только если билета нет: промах по паролю копит паузу.
    const ticket = new URLSearchParams(req.url.split('?')[1] || '').get('k');
    if (ticket) {
      // Просроченный билет — не промах по паролю: счётчик перебора не трогаем.
      if (req.method !== 'POST' || !faceTicketOk(ticket, t.id, faceMatch[1])) {
        return send(res, 401, '{"error":"билет на фото устарел"}');
      }
    } else if (!authed(req, t, ev)) return denied(res, t, ev);
    const recFile = path.join(t.fish, faceMatch[1] + '.json');
    const faceFile = path.join(t.fish, faceMatch[1] + '.face.jpg');
    const save = (image) => {
      let rec;
      try { rec = JSON.parse(fs.readFileSync(recFile, 'utf8')); }
      catch (e) { return send(res, 404, '{"error":"not found"}'); }
      // Старый файл сначала убираем, а не переписываем: кэш списка сверяется
      // по mtime папки, а он меняется только на создание и удаление.
      if (fs.existsSync(faceFile)) removeData(faceFile);
      if (image) { writeData(faceFile, image); rec.face = Date.now(); }
      else delete rec.face;
      writeData(recFile, JSON.stringify(rec));
      console.log(`${image ? '+' : '-'} фото пилота у ${rec.id} в ${t.id}`);
      notify(t);
      send(res, 200, JSON.stringify({ ok: true, face: rec.face || null }));
    };
    if (req.method === 'DELETE') return save(null);
    if (worldOf(readMeta(t)) !== 'space') return send(res, 400, '{"error":"фото пилота есть только в космосе"}');
    if (diskFull()) return send(res, 507, '{"error":"на сервере кончилось место"}');
    return readBody(req, res, (data) => {
      if (!/^data:image\/jpeg;base64,/.test(data.image || '')) {
        return send(res, 400, '{"error":"нужно image (dataURL jpeg)"}');
      }
      if (tooHeavy(data.image, LIMITS.faceBytes)) return send(res, 413, '{"error":"фото слишком тяжёлое"}');
      save(Buffer.from(data.image.split(',')[1], 'base64'));
    });
  }

  // В аквариуме живут рыбки двух пород, и обе заводятся здесь.
  //   раскрашенные — {kind, texture}: рядом с записью ложится <id>.png
  //                  с рисунком ребёнка;
  //   покупные      — {type:'pack', model}: картинки нет, текстура своя,
  //                  внутри модели.
  // У старых записей поля type нет — они раскрашенные по умолчанию.
  if (req.method === 'POST' && url === '/fish') {
    // Ёлка сама снимает старые игрушки, когда ветки кончились, поэтому её
    // предел выше: он про место на диске, а не про тесноту на экране.
    const max = worldOf(readMeta(t)) === 'xmas' ? LIMITS.toys : LIMITS.fish;
    if (listFish(t).length >= max) {
      return send(res, 409, JSON.stringify({ error: 'здесь уже ' + max + ' — тесно' }));
    }
    if (diskFull()) return send(res, 507, '{"error":"на сервере кончилось место"}');
    return readBody(req, res, (data) => {
      const fid = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

      if (data.type === 'pack') {
        // Аквариуму — купленный пак, остальным мирам — виды их манифеста.
        const world = worldOf(readMeta(t));
        const list = world === 'aquarium' ? listPack() : worldSpecies(world);
        const model = list.find((m) => m.name === data.model);
        if (!model) return send(res, 400, '{"error":"нет такой модели в паке"}');
        ensureTank(t);
        writeData(path.join(t.fish, fid + '.json'), JSON.stringify({
          id: fid, type: 'pack', model: model.name, title: model.title,
          created: new Date().toISOString()
        }));
        console.log(`+ готовый ${model.name} в ${t.id} — всего ${listFish(t).length}`);
        notify(t);
        return send(res, 200, JSON.stringify({ ok: true, id: fid }));
      }

      if (!data.kind || !/^data:image\/(png|jpeg);base64,/.test(data.texture || '')) {
        return send(res, 400, '{"error":"нужны kind и texture (dataURL png/jpeg)"}');
      }
      if (tooHeavy(data.texture, LIMITS.fishBytes)) {
        return send(res, 413, '{"error":"картинка рыбки слишком тяжёлая"}');
      }
      // Ёлка: вместе с игрушкой прислали рыбку, которая её принесёт. Рыбка —
      // обычная запись, игрушка ссылается на неё полем carrier.
      const own = worldOf(readMeta(t)) === 'xmas' ? data.carrierFish : null;
      if (own) {
        if (!own.kind || !/^data:image\/(png|jpeg);base64,/.test(own.texture || '')) {
          return send(res, 400, '{"error":"рыбке нужны kind и texture"}');
        }
        if (tooHeavy(own.texture, LIMITS.fishBytes)) {
          return send(res, 413, '{"error":"картинка рыбки слишком тяжёлая"}');
        }
      }
      ensureTank(t);
      // Множитель размера с ползунка на съёмке. Кламп обязателен: поле идёт
      // прямо в сцену, и рыбка «size: 100» заслонила бы весь аквариум.
      const size = Math.round(Math.min(1.5, Math.max(0.5, Number(data.size) || 1)) * 100) / 100;
      const png = Buffer.from(data.texture.split(',')[1], 'base64');
      writeData(path.join(t.fish, fid + '.png'), png);
      const rec = { id: fid, kind: String(data.kind), size, created: new Date().toISOString() };
      if (own) {
        rec.carrier = fid + 'c';
        writeData(path.join(t.fish, rec.carrier + '.png'), Buffer.from(own.texture.split(',')[1], 'base64'));
        writeData(path.join(t.fish, rec.carrier + '.json'), JSON.stringify({
          id: rec.carrier, kind: String(own.kind), size: 1, created: rec.created
        }));
      }
      writeData(path.join(t.fish, fid + '.json'), JSON.stringify(rec));
      console.log(`+ рыбка ${data.kind} в ${t.id} (${Math.round(png.length / 1024)} КБ) — всего ${listFish(t).length}`);
      notify(t);
      send(res, 200, JSON.stringify({ ok: true, id: fid }));
    });
  }

  const delMatch = url.match(/^\/fish\/([a-z0-9-]+)$/);
  // Имя модели («чей корабль»): видно в управлении и табличкой на экране.
  if (req.method === 'PATCH' && delMatch) {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    const recFile = path.join(t.fish, delMatch[1] + '.json');
    return readBody(req, res, (data) => {
      let rec;
      try { rec = JSON.parse(fs.readFileSync(recFile, 'utf8')); }
      catch (e) { return send(res, 404, '{"error":"not found"}'); }
      const name = String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 24).trim();
      if (name) rec.name = name; else delete rec.name;
      // Удалить и создать, а не переписать: кэш списка сверяется по mtime
      // папки, а он меняется только на создание и удаление файлов.
      removeData(recFile);
      writeData(recFile, JSON.stringify(rec));
      notify(t);
      send(res, 200, JSON.stringify({ ok: true, name: rec.name || null }));
    });
  }
  if (req.method === 'DELETE' && delMatch) {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    const n = trashFish(t, delMatch[1]);
    if (n) { console.log(`- рыбка ${delMatch[1]} из ${t.id} → в корзину`); notify(t); }
    return send(res, n ? 200 : 404, JSON.stringify({ ok: !!n }));
  }

  if (req.method === 'DELETE' && url === '/fish') {
    if (!authed(req, t, ev)) return denied(res, t, ev);
    const list = listFish(t);
    list.forEach((f) => trashFish(t, f.id));
    console.log(`аквариум ${t.id} очищен, ${list.length} рыбок → в корзину`);
    notify(t);
    return send(res, 200, JSON.stringify({ ok: true, removed: list.length }));
  }

  if (req.method === 'GET' && url === '/backgrounds') {
    return send(res, 200, JSON.stringify(listBackgrounds(t)));
  }

  // Имя файла придумывает сервер — так в папку не попадёт ни «../»,
  // ни перезапись чужого файла одинаковым именем.
  if (req.method === 'POST' && url === '/backgrounds') {
    if (worldOf(readMeta(t)) === 'dino') return send(res, 400, '{"error":"у динозавров своя сцена, картинку в неё не поставить"}');
    if (readDirSafe(t.backgrounds).length >= LIMITS.backgrounds) {
      return send(res, 409, JSON.stringify({ error: 'своих фонов уже ' + LIMITS.backgrounds }));
    }
    if (diskFull()) return send(res, 507, '{"error":"на сервере кончилось место"}');
    return readBody(req, res, (data) => {
      const m = /^data:image\/(png|jpeg|webp);base64,/.exec(data.image || '');
      if (!m) return send(res, 400, '{"error":"нужен image: dataURL png/jpeg/webp"}');
      if (tooHeavy(data.image, LIMITS.bgBytes)) {
        return send(res, 413, '{"error":"фон слишком тяжёлый"}');
      }
      const buf = Buffer.from(data.image.slice(m[0].length), 'base64');
      if (!buf.length) return send(res, 400, '{"error":"пустая картинка"}');
      ensureTank(t);
      const ext = m[1] === 'jpeg' ? '.jpg' : '.' + m[1];
      const name = UPLOAD_PREFIX + Date.now().toString(36) + '-' +
                   Math.random().toString(36).slice(2, 6) + ext;
      writeData(path.join(t.backgrounds, name), buf);
      console.log(`+ фон ${name} в ${t.id} (${Math.round(buf.length / 1024)} КБ)`);
      send(res, 200, JSON.stringify({
        ok: true, name, url: '/data/tanks/' + t.id + '/backgrounds/' + name
      }));
    });
  }

  const bgDelMatch = url.match(/^\/backgrounds\/(.+)$/);
  if (req.method === 'DELETE' && bgDelMatch) {
    const name = path.basename(bgDelMatch[1]);
    if (!isUpload(name) || !IMG_RE.test(name)) {
      return send(res, 403, '{"error":"встроенный фон удалить нельзя"}');
    }
    const file = path.join(t.backgrounds, name);
    if (!fs.existsSync(file)) return send(res, 404, '{"error":"not found"}');
    removeData(file);
    // Если удалили фон, который сейчас стоит в сцене, — выдаём случайный,
    // иначе аквариум остался бы с битой ссылкой до следующей смены настроек.
    const s = readSettings(t);
    if (s.background === name) {
      writeSettings(t, { background: randomBackground(worldOf(readMeta(t))) });
      notify(t);
    }
    console.log(`- фон ${name} из ${t.id} удалён`);
    return send(res, 200, '{"ok":true}');
  }

  if (req.method === 'GET' && url === '/settings') {
    return sendPoll(req, res, settingsPayload(t, ev));
  }

  if ((req.method === 'POST' || req.method === 'PUT') && url === '/settings') {
    return readBody(req, res, (patch) => {
      const cur = readSettings(t);
      const merged = Object.assign({}, cur, patch);
      // Храним только известные ключи. Неизвестное имя фона не оставляет
      // аквариум пустым, а сохраняет прежнюю картинку.
      const clean = {
        background: (typeof merged.background === 'string' && backgroundUrl(t, merged.background))
          ? merged.background : cur.background
      };
      writeSettings(t, clean);
      notify(t);
      send(res, 200, JSON.stringify(clean));
    });
  }

  if (req.method === 'POST' && url === '/feed') {
    ev.feedAt = Date.now();
    console.log(`🐟 корм насыпан в ${t.id}`);
    notify(t);
    return send(res, 200, JSON.stringify({ ok: true, feedAt: ev.feedAt }));
  }

  // Пин для телевизора. Без пароля: он не даёт ничего сверх самого кода,
  // а выдачу с одного адреса ограничивает allowNewPin.
  if (req.method === 'POST' && url === '/pin') {
    if (!fs.existsSync(t.meta)) return send(res, 404, '{"error":"нет такого аквариума"}');
    if (!allowNewPin(clientKey(req))) {
      return send(res, 429, '{"error":"слишком часто; подожди немного"}');
    }
    const p = makePin(t.id);
    if (!p) return send(res, 503, '{"error":"свободных кодов нет — попробуй позже"}');
    return send(res, 200, JSON.stringify({ pin: p.pin, ttl: Math.ceil(p.ttl / 1000) }));
  }

  send(res, 404, '{"error":"unknown api"}');
}

function handleApi(req, res, url) {
  // Пак один на все аквариумы, поэтому ручка общая.
  if (req.method === 'GET' && url === '/api/pack') {
    return send(res, 200, JSON.stringify(listPack()));
  }

  // Обмен пина на код аквариума. Перебор душится той же растущей паузой,
  // что и пароль: комбинаций всего девяносто тысяч, без паузы их перебрали
  // бы за вечер. Пауза по адресу: аквариум по пину ещё неизвестен.
  const pm = url.match(/^\/api\/pin\/(\d{5})$/);
  if (req.method === 'GET' && pm) {
    const ev = pinMissFor(clientKey(req));
    const wait = blockedFor(ev);
    if (wait) {
      return send(res, 429, JSON.stringify({ error: 'слишком много попыток', retryAfter: Math.ceil(wait / 1000) }));
    }
    sweepPins();
    const hit = pins.get(pm[1]);
    if (!hit) { noteFail(ev); return send(res, 404, '{"error":"нет такого кода"}'); }
    ev.fails = 0;
    ev.blockUntil = 0;
    return send(res, 200, JSON.stringify({ id: hit.id }));
  }

  // Демо-аквариум для главной: код задаётся переменной AQUA_DEMO_TANK.
  // Не задан или удалён — 404, и кнопка «Посмотреть» просто не появляется.
  if (req.method === 'GET' && url === '/api/demo') {
    const demo = String(process.env.AQUA_DEMO_TANK || '').trim();
    if (demo && TANK_ID_RE.test(demo) && fs.existsSync(tank(demo).meta)) {
      return send(res, 200, JSON.stringify({ id: demo }));
    }
    return send(res, 404, '{"error":"демо не настроено"}');
  }

  if (req.method === 'POST' && url === '/api/tanks') {
    if (tanksCount() >= LIMITS.tanks) {
      return send(res, 507, '{"error":"на сервере больше нет места для новых аквариумов"}');
    }
    if (!allowNewTank(clientKey(req))) {
      return send(res, 429, '{"error":"слишком часто; попробуй через час"}');
    }
    return readBody(req, res, (data) => {
      const id = newTankId();
      const t = tank(id);
      ensureTank(t);
      // Пароль либо свой, либо придуманный сервером: аквариум без пароля
      // не заводим — потом его никто не поставит, а рыбок удалит любой,
      // кому переслали ссылку.
      const pass = String(data.password || '').trim() || makePass();
      const salt = crypto.randomBytes(16).toString('hex');
      const world = WORLDS.includes(data.world) ? data.world : 'aquarium';
      const meta = {
        id,
        name: String(data.name || '').trim().slice(0, 60) || 'Мой аквариум',
        created: new Date().toISOString(),
        world,
        salt,
        hash: hashPass(pass, salt)
      };
      writeData(t.meta, JSON.stringify(meta));
      // Новое пространство сразу с картинкой: какая достанется — дело
      // случая. У ёлки сцена своя — она остаётся без картинки.
      const background = randomBackground(world);
      if (background) {
        writeSettings(t, { background });
        console.log(`+ ${world} «${meta.name}» (${id}), фон ${background}`);
      } else {
        console.log(`+ ${world} «${meta.name}» (${id})`);
      }
      // Единственный раз, когда пароль уходит с сервера в открытом виде:
      // страница показывает его хозяину и просит сохранить.
      send(res, 200, JSON.stringify(Object.assign(publicMeta(meta), { password: pass })));
    });
  }

  const m = url.match(/^\/api\/t\/([^/]+)(\/.*)?$/);
  if (m) {
    if (!TANK_ID_RE.test(m[1])) return send(res, 404, '{"error":"нет такого аквариума"}');
    return handleTankApi(req, res, tank(m[1]), m[2] || '/');
  }

  send(res, 404, '{"error":"unknown api"}');
}

// ── статика ────────────────────────────────────────────────────────────────
// Красивые адреса аквариума разворачиваются в обычные файлы. Сами страницы
// достают id из location.pathname, поэтому файл один на все аквариумы.
const WORLD_PAGES = {
  aquarium: 'demos/realistic-tank.html',
  space: 'demos/space.html',
  xmas: 'demos/xmas.html',
  forest: 'demos/forest.html',
  dino: 'demos/dino.html'
};

function pageFor(url) {
  if (url === '/') return 'index.html';
  const m = url.match(/^\/t\/([^/]+)(?:\/(admin|capture|pilot))?\/?$/);
  if (!m || !TANK_ID_RE.test(m[1])) return null;
  if (m[2] === 'admin') return 'admin.html';
  if (m[2] === 'capture') return 'capture.html';
  if (m[2] === 'pilot') return 'pilot.html';   // космос: фото пилота с телефона по QR
  // Страница сцены зависит от мира: он записан в meta при создании.
  return WORLD_PAGES[worldOf(readMeta(tank(m[1])))];
}

// Раздаём перечисленное, а не всё, что лежит рядом с сервером. Иначе по сети
// уезжает и .git, и детские рисунки из data/, и купленный пак моделей —
// папка с ним лежит в том же каталоге проекта.
const STATIC_DIRS = ['/assets/', '/vendor/', '/demos/', '/tools/'];
const STATIC_FILES = ['/print.html', '/terms.html', '/favicon.ico'];
// Из data наружу смотрят только две вещи: свои фоны и снимок сцены.
// Текстуры рыбок отдаёт API, всё остальное — не для сети.
const DATA_FILE_RE = /^\/data\/tanks\/([^/]+)\/(?:preview\.jpg|backgrounds\/[\w.-]+)$/;

function staticFor(url) {
  const data = url.match(DATA_FILE_RE);
  const allowed = data
    ? TANK_ID_RE.test(data[1])
    : STATIC_FILES.includes(url) || STATIC_DIRS.some((dir) => url.startsWith(dir));
  if (!allowed) return null;

  const file = path.normalize(path.join(ROOT, url));
  // Сравниваем с разделителем на конце: без него мимо проверки проходит
  // соседняя папка, имя которой начинается так же («…/009 aqua-backup»).
  return file.startsWith(ROOT + path.sep) ? file : null;
}

// Пережатые двойники лежат в подпапке webp/ рядом с оригиналом, а не бок о бок
// с ним: listBackgrounds() читает папку целиком и показал бы каждый фон дважды.
// Имя файла в настройках аквариума остаётся прежним («01-0.png») — подменяем
// только то, что уходит в сеть.
const WEBP_SRC_RE = /\.(png|jpe?g)$/i;

function webpTwin(file) {
  if (!WEBP_SRC_RE.test(file)) return null;
  const twin = path.join(
    path.dirname(file), 'webp', path.basename(file).replace(WEBP_SRC_RE, '.webp')
  );
  return fs.existsSync(twin) ? twin : null;
}

// Код правим часто, поэтому он перепроверяется всегда — но с ETag перепроверка
// стоит 304 вместо повторной выкачки. Картинки и модели меняются редко, их
// держим сутки; всё из data/ живёт вместе с аквариумом и меняется на ходу.
function cacheControl(ext, url) {
  if (ext === '.html' || ext === '.js' || ext === '.css') return 'no-cache';
  if (url.startsWith('/data/')) return 'no-cache';
  return 'public, max-age=86400';
}

http.createServer((req, res) => {
  // битый %-escape от сканеров (`/%`, `/%E0%A4%A`) ронял весь процесс
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); }
  catch { res.writeHead(400); return res.end(); }

  if (url.startsWith('/api/')) return handleApi(req, res, url);

  const page = pageFor(url);
  let file = page ? path.join(ROOT, page) : staticFor(url);

  if (!file) return send(res, 404, 'not found', 'text/plain');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, 'not found', 'text/plain');
  }

  // Договариваемся по Accept, а не по имени файла: старые ссылки на .png в
  // настройках аквариумов продолжают работать, а браузер получает webp.
  const canWebp = WEBP_SRC_RE.test(file);
  if (canWebp && /image\/webp/.test(req.headers.accept || '')) {
    file = webpTwin(file) || file;
  }

  const ext = path.extname(file).toLowerCase();
  const stat = fs.statSync(file);
  // Размер и время правки вместо хэша: считать его на каждый запрос к
  // трёхмегабайтной картинке дороже, чем отдать её.
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const headers = { 'Cache-Control': cacheControl(ext, url), ETag: etag };
  // Без Vary кэш-посредник отдал бы webp тому, кто его не понимает.
  if (canWebp) headers.Vary = 'Accept';

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }

  headers['Content-Type'] = MIME[ext] || 'application/octet-stream';
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Аквариумы: http://localhost:${PORT}/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`С телефона (Wi-Fi ${name}): http://${net.address}:${PORT}/`);
      }
    }
  }

  // Корзину чистим при старте и раз в сутки: сервер домашний, его перезапускают
  // редко, а обещание «через 30 дней» должно выполняться и без перезапуска.
  retireWorlds();
  purgeTrash();
  setInterval(purgeTrash, 24 * 60 * 60 * 1000).unref();

  // Размер data: считаем при старте и раз в сутки, в фоне. Между обходами
  // счётчик поправляют сами записи — см. writeData(), — а у потолка обход
  // учащается сам, см. addDataBytes().
  rescanData();
  setInterval(rescanData, DATA_RESCAN_MS).unref();
});
