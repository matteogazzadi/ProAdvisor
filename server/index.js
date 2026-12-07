const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const { db, DATA_DIR } = require('./db');
const CATEGORIES = require('./categories');

const PORT = Number(process.env.PORT) || 3000;
const SESSION_DAYS = 30;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

/* ---------- utilità ---------- */

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
  res.cookie('sid', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 864e5,
  });
}

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intOrNull = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const isCategory = (c) => CATEGORIES.some((x) => x.id === c);

function publicUser(u) {
  return u && { id: u.id, name: u.name, email: u.email, role: u.role };
}

/* ---------- autenticazione ---------- */

app.use((req, _res, next) => {
  const token = req.cookies.sid;
  if (token) {
    const row = db
      .prepare(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > ?`
      )
      .get(token, Date.now());
    if (row) req.user = row;
  }
  next();
});

const requireAuth = (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: 'Devi effettuare l’accesso.' });
const requirePro = (req, res, next) =>
  req.user?.role === 'pro' ? next() : res.status(403).json({ error: 'Area riservata ai professionisti.' });

app.post('/api/auth/register', (req, res) => {
  const name = str(req.body.name, 80);
  const email = str(req.body.email, 120).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const role = req.body.role === 'pro' ? 'pro' : 'client';

  if (name.length < 2) return res.status(400).json({ error: 'Inserisci il tuo nome.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Email non valida.' });
  if (password.length < 6) return res.status(400).json({ error: 'La password deve avere almeno 6 caratteri.' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))
    return res.status(409).json({ error: 'Esiste già un account con questa email.' });

  let category, city;
  if (role === 'pro') {
    category = str(req.body.category, 40);
    city = str(req.body.city, 80);
    if (!isCategory(category)) return res.status(400).json({ error: 'Scegli la tua categoria.' });
    if (!city) return res.status(400).json({ error: 'Indica la città in cui lavori.' });
  }

  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email, hashPassword(password), role);
  const id = Number(lastInsertRowid);

  if (role === 'pro') {
    db.prepare('INSERT INTO pros (user_id, category, city) VALUES (?, ?, ?)').run(id, category, city);
  }

  createSession(res, id);
  res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
});

app.post('/api/auth/login', (req, res) => {
  const email = str(req.body.email, 120).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash))
    return res.status(401).json({ error: 'Email o password non corretti.' });
  createSession(res, user.id);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.cookies.sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.cookies.sid);
  res.clearCookie('sid');
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => res.json({ user: publicUser(req.user) || null }));

/* ---------- dati pubblici ---------- */

const PRO_SELECT = `
  SELECT u.id, u.name, u.created_at, p.category, p.city, p.headline, p.bio, p.skills, p.phone,
         p.hourly_rate, p.years_experience, p.avatar, p.verified,
         COALESCE(r.avg_rating, 0) AS avg_rating, COALESCE(r.review_count, 0) AS review_count,
         (SELECT path FROM photos ph WHERE ph.pro_id = u.id ORDER BY ph.id LIMIT 1) AS cover
  FROM users u
  JOIN pros p ON p.user_id = u.id
  LEFT JOIN (SELECT pro_id, AVG(rating) AS avg_rating, COUNT(*) AS review_count
             FROM reviews GROUP BY pro_id) r ON r.pro_id = u.id`;

function formatPro(row) {
  return {
    ...row,
    skills: JSON.parse(row.skills || '[]'),
    avg_rating: Math.round(row.avg_rating * 10) / 10,
    verified: !!row.verified,
    category_name: CATEGORIES.find((c) => c.id === row.category)?.name || row.category,
  };
}

app.get('/api/categories', (_req, res) => {
  const counts = Object.fromEntries(
    db.prepare('SELECT category, COUNT(*) AS n FROM pros GROUP BY category').all().map((r) => [r.category, r.n])
  );
  res.json(CATEGORIES.map((c) => ({ ...c, count: counts[c.id] || 0 })));
});

app.get('/api/stats', (_req, res) => {
  res.json({
    pros: db.prepare('SELECT COUNT(*) AS n FROM pros').get().n,
    reviews: db.prepare('SELECT COUNT(*) AS n FROM reviews').get().n,
    cities: db.prepare('SELECT COUNT(DISTINCT lower(city)) AS n FROM pros').get().n,
  });
});

app.get('/api/cities', (_req, res) => {
  res.json(db.prepare('SELECT city, COUNT(*) AS n FROM pros GROUP BY lower(city) ORDER BY n DESC').all().map((r) => r.city));
});

app.get('/api/pros', (req, res) => {
  const where = [];
  const params = [];
  const q = str(req.query.q, 100);
  const category = str(req.query.category, 40);
  const city = str(req.query.city, 80);
  const minRating = Number(req.query.minRating) || 0;

  if (q) {
    where.push('(u.name LIKE ? OR p.headline LIKE ? OR p.bio LIKE ? OR p.skills LIKE ? OR p.category LIKE ?)');
    params.push(...Array(5).fill(`%${q}%`));
  }
  if (category) {
    where.push('p.category = ?');
    params.push(category);
  }
  if (city) {
    where.push('p.city LIKE ?');
    params.push(`%${city}%`);
  }
  if (minRating) {
    where.push('COALESCE(r.avg_rating, 0) >= ?');
    params.push(minRating);
  }

  const sorts = {
    rating: 'avg_rating DESC, review_count DESC',
    reviews: 'review_count DESC, avg_rating DESC',
    price: 'p.hourly_rate IS NULL, p.hourly_rate ASC',
    recent: 'u.created_at DESC',
  };
  const order = sorts[req.query.sort] || sorts.rating;
  const limit = Math.min(intOrNull(req.query.limit) || 60, 100);

  const rows = db
    .prepare(`${PRO_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`)
    .all(...params);
  res.json(rows.map(formatPro));
});

app.get('/api/pros/:id', (req, res) => {
  const row = db.prepare(`${PRO_SELECT} WHERE u.id = ?`).get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Professionista non trovato.' });
  const photos = db.prepare('SELECT id, path, caption FROM photos WHERE pro_id = ? ORDER BY id').all(row.id);
  const reviews = db
    .prepare(
      `SELECT r.id, r.rating, r.title, r.body, r.created_at, u.name AS author, r.user_id
       FROM reviews r JOIN users u ON u.id = r.user_id WHERE r.pro_id = ? ORDER BY r.created_at DESC, r.id DESC`
    )
    .all(row.id);
  const distribution = [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: reviews.filter((r) => r.rating === s).length }));
  res.json({ ...formatPro(row), photos, reviews, distribution });
});

/* ---------- recensioni ---------- */

app.post('/api/pros/:id/reviews', requireAuth, (req, res) => {
  const proId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM pros WHERE user_id = ?').get(proId))
    return res.status(404).json({ error: 'Professionista non trovato.' });
  if (proId === req.user.id) return res.status(400).json({ error: 'Non puoi recensire te stesso.' });

  const rating = parseInt(req.body.rating, 10);
  const title = str(req.body.title, 120);
  const body = str(req.body.body, 3000);
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Seleziona un voto da 1 a 5 stelle.' });
  if (body.length < 10) return res.status(400).json({ error: 'Scrivi almeno qualche parola (10 caratteri).' });

  db.prepare(
    `INSERT INTO reviews (pro_id, user_id, rating, title, body) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (pro_id, user_id) DO UPDATE SET rating = excluded.rating, title = excluded.title,
       body = excluded.body, created_at = datetime('now')`
  ).run(proId, req.user.id, rating, title, body);
  res.status(201).json({ ok: true });
});

app.delete('/api/reviews/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM reviews WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Recensione non trovata.' });
  res.json({ ok: true });
});

/* ---------- area professionista ---------- */

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[file.mimetype];
      cb(null, crypto.randomBytes(12).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) =>
    cb(null, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)),
});

function removeUpload(p) {
  if (p && p.startsWith('/uploads/')) fs.rm(path.join(UPLOAD_DIR, path.basename(p)), { force: true }, () => {});
}

app.put('/api/me/profile', requireAuth, requirePro, (req, res) => {
  const b = req.body;
  const name = str(b.name, 80);
  const category = str(b.category, 40);
  const city = str(b.city, 80);
  if (name.length < 2) return res.status(400).json({ error: 'Inserisci il nome.' });
  if (!isCategory(category)) return res.status(400).json({ error: 'Categoria non valida.' });
  if (!city) return res.status(400).json({ error: 'Indica la città.' });

  const skills = (Array.isArray(b.skills) ? b.skills : [])
    .map((s) => str(s, 40))
    .filter(Boolean)
    .slice(0, 20);

  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  db.prepare(
    `UPDATE pros SET category = ?, city = ?, headline = ?, bio = ?, skills = ?, phone = ?,
       hourly_rate = ?, years_experience = ? WHERE user_id = ?`
  ).run(
    category,
    city,
    str(b.headline, 120),
    str(b.bio, 3000),
    JSON.stringify([...new Set(skills)]),
    str(b.phone, 30),
    intOrNull(b.hourly_rate),
    intOrNull(b.years_experience),
    req.user.id
  );
  res.json({ ok: true });
});

app.post('/api/me/avatar', requireAuth, requirePro, upload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Carica un’immagine (JPG, PNG, WEBP, max 5MB).' });
  const old = db.prepare('SELECT avatar FROM pros WHERE user_id = ?').get(req.user.id);
  removeUpload(old?.avatar);
  const p = '/uploads/' + req.file.filename;
  db.prepare('UPDATE pros SET avatar = ? WHERE user_id = ?').run(p, req.user.id);
  res.json({ avatar: p });
});

app.post('/api/me/photos', requireAuth, requirePro, upload.array('photos', 10), (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'Carica almeno un’immagine (JPG, PNG, WEBP, max 5MB).' });
  const count = db.prepare('SELECT COUNT(*) AS n FROM photos WHERE pro_id = ?').get(req.user.id).n;
  const room = Math.max(0, 30 - count);
  const ins = db.prepare('INSERT INTO photos (pro_id, path) VALUES (?, ?)');
  req.files.forEach((f, i) => (i < room ? ins.run(req.user.id, '/uploads/' + f.filename) : removeUpload('/uploads/' + f.filename)));
  res.status(201).json({ ok: true, skipped: Math.max(0, req.files.length - room) });
});

app.patch('/api/me/photos/:id', requireAuth, requirePro, (req, res) => {
  db.prepare('UPDATE photos SET caption = ? WHERE id = ? AND pro_id = ?').run(str(req.body.caption, 140), Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

app.delete('/api/me/photos/:id', requireAuth, requirePro, (req, res) => {
  const photo = db.prepare('SELECT * FROM photos WHERE id = ? AND pro_id = ?').get(Number(req.params.id), req.user.id);
  if (!photo) return res.status(404).json({ error: 'Foto non trovata.' });
  db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id);
  removeUpload(photo.path);
  res.json({ ok: true });
});

app.get('/api/me/reviews', requireAuth, (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT r.*, u.name AS pro_name FROM reviews r JOIN users u ON u.id = r.pro_id
         WHERE r.user_id = ? ORDER BY r.created_at DESC`
      )
      .all(req.user.id)
  );
});

/* ---------- messaggi ---------- */

const MSG_MAX = 2000;

// Restituisce la conversazione solo se l'utente ne fa parte.
function getConversation(id, userId) {
  return db
    .prepare('SELECT * FROM conversations WHERE id = ? AND (client_id = ? OR pro_id = ?)')
    .get(Number(id), userId, userId);
}

function addMessage(conversationId, senderId, body) {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?)')
    .run(conversationId, senderId, body);
  db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(conversationId);
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(lastInsertRowid));
}

// Avvia (o riprende) la conversazione con un professionista inviando il primo messaggio.
app.post('/api/pros/:id/messages', requireAuth, (req, res) => {
  const proId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM pros WHERE user_id = ?').get(proId))
    return res.status(404).json({ error: 'Professionista non trovato.' });
  if (proId === req.user.id) return res.status(400).json({ error: 'Non puoi scrivere a te stesso.' });
  const body = str(req.body.body, MSG_MAX);
  if (!body) return res.status(400).json({ error: 'Scrivi un messaggio.' });

  db.prepare('INSERT INTO conversations (client_id, pro_id) VALUES (?, ?) ON CONFLICT (client_id, pro_id) DO NOTHING').run(
    req.user.id,
    proId
  );
  const conv = db.prepare('SELECT id FROM conversations WHERE client_id = ? AND pro_id = ?').get(req.user.id, proId);
  addMessage(conv.id, req.user.id, body);
  res.status(201).json({ conversation_id: conv.id });
});

// Conversazione esistente con un professionista (per il pulsante sul profilo).
app.get('/api/pros/:id/conversation', requireAuth, (req, res) => {
  const conv = db
    .prepare('SELECT id FROM conversations WHERE client_id = ? AND pro_id = ?')
    .get(req.user.id, Number(req.params.id));
  res.json({ conversation_id: conv?.id || null });
});

app.get('/api/conversations', requireAuth, (req, res) => {
  const uid = req.user.id;
  const rows = db
    .prepare(
      `SELECT c.id, c.client_id, c.pro_id, c.updated_at,
              CASE WHEN c.client_id = ? THEN pu.name ELSE cu.name END AS other_name,
              CASE WHEN c.client_id = ? THEN c.pro_id ELSE c.client_id END AS other_id,
              CASE WHEN c.client_id = ? THEN p.avatar ELSE cp.avatar END AS other_avatar,
              CASE WHEN c.client_id = ? THEN p.category ELSE NULL END AS other_category,
              m.body AS last_body, m.sender_id AS last_sender, m.created_at AS last_at,
              (SELECT COUNT(*) FROM messages um WHERE um.conversation_id = c.id
                 AND um.sender_id != ? AND um.read_at IS NULL) AS unread
       FROM conversations c
       JOIN users cu ON cu.id = c.client_id
       JOIN users pu ON pu.id = c.pro_id
       JOIN pros p ON p.user_id = c.pro_id
       LEFT JOIN pros cp ON cp.user_id = c.client_id
       LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE conversation_id = c.id)
       WHERE c.client_id = ? OR c.pro_id = ?
       ORDER BY c.updated_at DESC, c.id DESC`
    )
    .all(uid, uid, uid, uid, uid, uid, uid);
  res.json(
    rows.map((r) => ({
      ...r,
      i_am: r.client_id === uid ? 'client' : 'pro',
      other_category_name: CATEGORIES.find((c) => c.id === r.other_category)?.name || null,
    }))
  );
});

app.get('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const conv = getConversation(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversazione non trovata.' });
  const after = intOrNull(req.query.after) || 0;
  const messages = db
    .prepare('SELECT id, sender_id, body, created_at, read_at FROM messages WHERE conversation_id = ? AND id > ? ORDER BY id')
    .all(conv.id, after);
  // Segna come letti i messaggi ricevuti.
  db.prepare("UPDATE messages SET read_at = datetime('now') WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL").run(
    conv.id,
    req.user.id
  );
  // Ultimo messaggio mio letto dall'altro, per mostrare "Letto".
  const lastRead = db
    .prepare('SELECT MAX(id) AS id FROM messages WHERE conversation_id = ? AND sender_id = ? AND read_at IS NOT NULL')
    .get(conv.id, req.user.id).id;
  res.json({ messages, last_read_id: lastRead || 0 });
});

app.post('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const conv = getConversation(req.params.id, req.user.id);
  if (!conv) return res.status(404).json({ error: 'Conversazione non trovata.' });
  const body = str(req.body.body, MSG_MAX);
  if (!body) return res.status(400).json({ error: 'Scrivi un messaggio.' });
  res.status(201).json(addMessage(conv.id, req.user.id, body));
});

app.get('/api/messages/unread', requireAuth, (req, res) => {
  const n = db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE (c.client_id = ? OR c.pro_id = ?) AND m.sender_id != ? AND m.read_at IS NULL`
    )
    .get(req.user.id, req.user.id, req.user.id).n;
  res.json({ unread: n });
});

/* ---------- statici ---------- */

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*splat', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: 'File troppo grande o non valido.' });
  console.error(err);
  res.status(500).json({ error: 'Errore del server.' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`ProAdvisor attivo su http://localhost:${PORT}`));
}

module.exports = { app, hashPassword };
