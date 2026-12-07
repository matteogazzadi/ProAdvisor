// Costruisce la versione di prova che gira tutta nel browser (nessun server).
// Uso: npm run build:demo  →  dist/demo/ (index.html, styles.css, app.js, mock-api.js, seed-data.js)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist', 'demo');

// 1. Genera i dati di esempio con il seed vero, in un database temporaneo.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proadvisor-demo-'));
process.env.DATA_DIR = tmp;
process.env.DB_FILE = path.join(tmp, 'demo.db');
const log = console.log;
console.log = () => {};
require('../server/seed');
console.log = log;
const { db } = require('../server/db');
const CATEGORIES = require('../server/categories');

const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
const toDataUri = (p) => {
  if (!p || !p.startsWith('/uploads/')) return p;
  const svg = fs.readFileSync(path.join(tmp, 'uploads', path.basename(p)), 'utf8');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
};

const data = {
  // Nella demo tutti gli account usano la password "password".
  users: all('SELECT id, name, email, role, created_at FROM users').map((u) => ({ ...u, password: 'password' })),
  pros: all('SELECT * FROM pros').map((p) => ({ ...p, skills: JSON.parse(p.skills), avatar: toDataUri(p.avatar) })),
  photos: all('SELECT * FROM photos').map((p) => ({ ...p, path: toDataUri(p.path) })),
  reviews: all('SELECT * FROM reviews'),
  conversations: all('SELECT * FROM conversations'),
  messages: all('SELECT * FROM messages'),
};
const builtAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
db.close();
fs.rmSync(tmp, { recursive: true, force: true });

// 2. Scrive i file della demo.
fs.mkdirSync(OUT, { recursive: true });
const seed = { version: 1, built_at: builtAt, categories: CATEGORIES, data };
fs.writeFileSync(
  path.join(OUT, 'seed-data.js'),
  '// Generato da scripts/build-demo.js: non modificare a mano.\nwindow.PROADVISOR_SEED = ' +
    JSON.stringify(seed).replace(/</g, '\\u003c') + ';\n'
);
fs.copyFileSync(path.join(ROOT, 'public', 'styles.css'), path.join(OUT, 'styles.css'));
fs.copyFileSync(path.join(ROOT, 'public', 'app.js'), path.join(OUT, 'app.js'));
fs.copyFileSync(path.join(ROOT, 'demo', 'mock-api.js'), path.join(OUT, 'mock-api.js'));

let html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const replaceOnce = (from, to) => {
  if (!html.includes(from)) throw new Error('index.html: non trovo ' + from);
  html = html.replace(from, to);
};
replaceOnce('<title>ProAdvisor — Trova professionisti di fiducia vicino a te</title>',
  '<title>ProAdvisor — Trova professionisti di fiducia vicino a te</title>\n' +
  '  <meta name="claude:search" content="Versione di prova di ProAdvisor, un sito dove cercare idraulici, elettricisti, facchini e altri artigiani, confrontarne voti, foto dei lavori e competenze, lasciare recensioni a stelle e scrivere ai professionisti in chat. Si può entrare come cliente o come professionista e modificare il profilo. Ricorda un portale di recensioni per servizi a domicilio." />');
replaceOnce('href="/styles.css"', 'href="styles.css"');
replaceOnce('<script src="/app.js" type="module"></script>',
  '<script>window.PROADVISOR_DEMO = true;</script>\n' +
  '  <script src="seed-data.js"></script>\n' +
  '  <script src="mock-api.js"></script>\n' +
  '  <script src="app.js" type="module"></script>');
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const kb = (f) => (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB';
log(`Demo creata in ${path.relative(ROOT, OUT)}/ (seed-data.js ${kb('seed-data.js')}, app.js ${kb('app.js')})`);
