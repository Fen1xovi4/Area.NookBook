// PDF для print.html: все листы мира — assets/pdf/<мир>.<язык>.pdf (кнопка
// «Скачать»), каждый лист — assets/pdf/one/<вид>.<язык>.pdf (печать на Apple).
//   PORT=8300 node server.js      (в соседнем окне)
//   node tools/make-pdf.js [http://localhost:8300]
// Печатает саму print.html браузером, поэтому метки в PDF ровно того же
// размера, что на бумаге. Перегенерировать после любой правки листов.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.argv[2] || 'http://localhost:8300';
const BROWSER = process.env.BROWSER_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = path.join(__dirname, '..', 'assets', 'pdf');
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^﻿/, ''));

const fish = read('assets/coloring/manifest.json').fish.filter((f) => !f.legacy);
const sheets = { all: fish.length, xmas: read('assets/xmas/manifest.json').ornaments.length };
fish.forEach((f) => { const w = f.world || 'aquarium'; sheets[w] = (sheets[w] || 0) + 1; });

const jobs = Object.keys(sheets).map((w) => ({ name: w, query: w === 'all' ? '' : '&world=' + w, pages: sheets[w] }));
fish.forEach((f) => jobs.push({ name: 'one/' + f.name, query: '&one=' + f.name, pages: 1 }));
read('assets/xmas/manifest.json').ornaments.forEach((o) =>
  jobs.push({ name: 'one/' + o.name, query: '&world=xmas&one=' + o.name, pages: 1 }));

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
