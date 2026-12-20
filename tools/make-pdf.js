// PDF для print.html: все листы мира — assets/pdf/<мир>.<язык>.pdf (кнопка
// «Скачать»), каждый лист — assets/pdf/one/<вид>.<язык>.pdf (печать на Apple).
//   PORT=8300 node server.js      (в соседнем окне)
//   node tools/make-pdf.js [http://localhost:8300] [--only=forest,dino]
// --only=<миры> — пересобрать только эти миры, их листы по одному и общий
// файл; остальные PDF не трогаются (они в git, незачем менять их зря).
// Печатает саму print.html браузером, поэтому метки в PDF ровно того же
// размера, что на бумаге. Перегенерировать после любой правки листов.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ARGS = process.argv.slice(2);
const BASE = ARGS.find((a) => !a.startsWith('--')) || 'http://localhost:8300';
const ONLY = (ARGS.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const BROWSER = process.env.BROWSER_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = path.join(__dirname, '..', 'assets', 'pdf');
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^﻿/, ''));

const fish = read('assets/coloring/manifest.json').fish.filter((f) => !f.legacy);
const sheets = { all: fish.length, xmas: read('assets/xmas/manifest.json').ornaments.length };
fish.forEach((f) => { const w = f.world || 'aquarium'; sheets[w] = (sheets[w] || 0) + 1; });

let jobs = Object.keys(sheets).map((w) => ({ name: w, world: w, query: w === 'all' ? '' : '&world=' + w, pages: sheets[w] }));
fish.forEach((f) => jobs.push({ name: 'one/' + f.name, world: f.world || 'aquarium', query: '&one=' + f.name, pages: 1 }));
read('assets/xmas/manifest.json').ornaments.forEach((o) =>
  jobs.push({ name: 'one/' + o.name, world: 'xmas', query: '&world=xmas&one=' + o.name, pages: 1 }));
if (ONLY.length) jobs = jobs.filter((j) => j.world === 'all' || ONLY.includes(j.world));

fs.mkdirSync(path.join(OUT, 'one'), { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aqua-pdf-'));
let bad = 0;
for (const job of jobs) {
  for (const lang of ['ru', 'en', 'pl']) {
    const file = path.join(OUT, `${job.name}.${lang}.pdf`);
    fs.rmSync(file, { force: true });
    execFileSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + profile,
      '--no-pdf-header-footer', '--virtual-time-budget=15000', '--print-to-pdf=' + file,
      `${BASE}/print.html?pdf&lang=${lang}${job.query}`], { stdio: 'ignore' });
    const buf = fs.readFileSync(file);
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    const ok = pages === job.pages;
    if (!ok) bad++;
    console.log(ok ? 'ok ' : 'НЕ ТО', path.basename(file), pages + ' стр. из ' + job.pages, Math.round(buf.length / 1024) + ' КБ');
  }
}
try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* браузер ещё держит профиль */ }
process.exit(bad ? 1 : 0);
