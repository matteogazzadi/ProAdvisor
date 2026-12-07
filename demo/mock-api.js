/*
 * ProAdvisor — demo nel browser.
 * Sostituisce il server Node: intercetta le chiamate fetch('/api/...') di app.js e le
 * gestisce con gli stessi dati e le stesse regole di server/index.js, salvando tutto
 * nel localStorage di chi prova la demo. I dati di partenza arrivano da seed-data.js,
 * generato da scripts/build-demo.js a partire da server/seed.js.
 */
(function () {
  const SEED = window.PROADVISOR_SEED;
  const KEY = 'proadvisor-demo-v' + SEED.version;
  const CATEGORIES = SEED.categories;
  const realFetch = window.fetch.bind(window);

  const toSql = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
  const nowStr = () => toSql(new Date());
  const fromSql = (s) => new Date(s.replace(' ', 'T') + 'Z');

  /* ---------- stato ---------- */

  function freshState() {
    const st = JSON.parse(JSON.stringify(SEED.data));
    // Le date del seed sono relative al momento della build: le riallineo ad adesso.
    const shift = Date.now() - fromSql(SEED.built_at).getTime();
    const move = (s) => (s ? toSql(new Date(fromSql(s).getTime() + shift)) : s);
    st.users.forEach((u) => (u.created_at = move(u.created_at)));
    st.reviews.forEach((r) => (r.created_at = move(r.created_at)));
    st.conversations.forEach((c) => { c.created_at = move(c.created_at); c.updated_at = move(c.updated_at); });
    st.messages.forEach((m) => { m.created_at = move(m.created_at); m.read_at = move(m.read_at); });
    st.photos.forEach((p) => (p.created_at = move(p.created_at)));
    st.session = null;
    return st;
  }

  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch { st = null; }
  if (!st || !st.users) st = freshState();

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
      return true;
    } catch (e) {
      // Storage assente: la demo continua in memoria. Spazio pieno: lo segnala chi chiama.
      return !(e && (e.name === 'QuotaExceededError' || e.code === 22));
    }
  }

  const nextId = (table) => st[table].reduce((m, r) => Math.max(m, r.id ?? r.user_id ?? 0), 0) + 1;
  const userById = (id) => st.users.find((u) => u.id === id);
  const proById = (id) => st.pros.find((p) => p.user_id === id);
  const currentUser = () => (st.session ? userById(st.session) : null);

  class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const fail = (status, message) => { throw new HttpError(status, message); };

  const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const intOrNull = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : null; };
  const isCategory = (c) => CATEGORIES.some((x) => x.id === c);
  const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role };
  const like = (hay, needle) => String(hay ?? '').toLowerCase().includes(needle.toLowerCase());

  function requireAuth(req) { if (!req.user) fail(401, 'Devi effettuare l’accesso.'); }
  function requirePro(req) { requireAuth(req); if (req.user.role !== 'pro') fail(403, 'Area riservata ai professionisti.'); }

  /* ---------- professionisti ---------- */

  function proView(p) {
    const u = userById(p.user_id);
    const revs = st.reviews.filter((r) => r.pro_id === p.user_id);
    const avg = revs.length ? revs.reduce((s, r) => s + r.rating, 0) / revs.length : 0;
    const cover = st.photos.filter((ph) => ph.pro_id === p.user_id).sort((a, b) => a.id - b.id)[0];
    return {
      id: u.id, name: u.name, created_at: u.created_at,
      category: p.category, city: p.city, headline: p.headline, bio: p.bio, skills: [...p.skills], phone: p.phone,
      hourly_rate: p.hourly_rate, years_experience: p.years_experience, avatar: p.avatar, verified: !!p.verified,
      avg_rating: Math.round(avg * 10) / 10, _avg: avg, review_count: revs.length, cover: cover?.path || null,
      category_name: CATEGORIES.find((c) => c.id === p.category)?.name || p.category,
    };
  }
  const clean = (v) => { const { _avg, ...rest } = v; return rest; };

  /* ---------- immagini caricate ---------- */

  async function toDataUrl(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) fail(400, 'Carica un’immagine (JPG, PNG, WEBP).');
    if (file.size > 5 * 1024 * 1024) fail(400, 'File troppo grande o non valido.');
    // Ridimensiono per restare nello spazio del browser.
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  }
  const FULL = 'Spazio della demo esaurito nel tuo browser: elimina qualche foto o usa “Ripristina”.';

  /* ---------- messaggi ---------- */

  function addMessage(convId, senderId, body) {
    const m = { id: nextId('messages'), conversation_id: convId, sender_id: senderId, body, created_at: nowStr(), read_at: null };
    st.messages.push(m);
    st.conversations.find((c) => c.id === convId).updated_at = m.created_at;
    return m;
  }
  const convFor = (id, uid) => st.conversations.find((c) => c.id === Number(id) && (c.client_id === uid || c.pro_id === uid));

  /* ---------- rotte (stesse di server/index.js) ---------- */

  const routes = [
    ['POST', /^\/api\/auth\/register$/, (req) => {
      const b = req.body;
      const name = str(b.name, 80);
      const email = str(b.email, 120).toLowerCase();
      const password = typeof b.password === 'string' ? b.password : '';
      const role = b.role === 'pro' ? 'pro' : 'client';
      if (name.length < 2) fail(400, 'Inserisci il tuo nome.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Email non valida.');
      if (password.length < 6) fail(400, 'La password deve avere almeno 6 caratteri.');
      if (st.users.some((u) => u.email === email)) fail(409, 'Esiste già un account con questa email.');
      let category, city;
      if (role === 'pro') {
        category = str(b.category, 40);
        city = str(b.city, 80);
        if (!isCategory(category)) fail(400, 'Scegli la tua categoria.');
        if (!city) fail(400, 'Indica la città in cui lavori.');
      }
      const u = { id: nextId('users'), name, email, password, role, created_at: nowStr() };
      st.users.push(u);
      if (role === 'pro') {
        st.pros.push({ user_id: u.id, category, city, headline: '', bio: '', skills: [], phone: '', hourly_rate: null, years_experience: null, avatar: null, verified: 0 });
      }
      st.session = u.id;
      return [201, { user: publicUser(u) }];
    }],
    ['POST', /^\/api\/auth\/login$/, (req) => {
      const email = str(req.body.email, 120).toLowerCase();
      const u = st.users.find((x) => x.email === email);
      if (!u || u.password !== req.body.password) fail(401, 'Email o password non corretti.');
      st.session = u.id;
      return { user: publicUser(u) };
    }],
    ['POST', /^\/api\/auth\/logout$/, () => { st.session = null; return { ok: true }; }],
    ['GET', /^\/api\/auth\/me$/, (req) => ({ user: publicUser(req.user) || null })],

    ['GET', /^\/api\/categories$/, () => CATEGORIES.map((c) => ({ ...c, count: st.pros.filter((p) => p.category === c.id).length }))],
    ['GET', /^\/api\/stats$/, () => ({
      pros: st.pros.length,
      reviews: st.reviews.length,
      cities: new Set(st.pros.map((p) => p.city.toLowerCase())).size,
    })],
    ['GET', /^\/api\/cities$/, () => {
      const m = new Map();
      st.pros.forEach((p) => { const k = p.city.toLowerCase(); const e = m.get(k) || { city: p.city, n: 0 }; e.n++; m.set(k, e); });
      return [...m.values()].sort((a, b) => b.n - a.n).map((e) => e.city);
    }],
    ['GET', /^\/api\/pros$/, (req) => {
      const q = str(req.query.get('q'), 100);
      const category = str(req.query.get('category'), 40);
      const city = str(req.query.get('city'), 80);
      const minRating = Number(req.query.get('minRating')) || 0;
      let list = st.pros.map(proView).filter((p) =>
        (!q || [p.name, p.headline, p.bio, JSON.stringify(p.skills), p.category].some((h) => like(h, q))) &&
        (!category || p.category === category) &&
        (!city || like(p.city, city)) &&
        (!minRating || p._avg >= minRating));
      const sorts = {
        rating: (a, b) => b._avg - a._avg || b.review_count - a.review_count,
        reviews: (a, b) => b.review_count - a.review_count || b._avg - a._avg,
        price: (a, b) => (a.hourly_rate == null) - (b.hourly_rate == null) || (a.hourly_rate ?? 0) - (b.hourly_rate ?? 0),
        recent: (a, b) => (b.created_at > a.created_at ? 1 : b.created_at < a.created_at ? -1 : 0),
      };
      list.sort(sorts[req.query.get('sort')] || sorts.rating);
      const limit = Math.min(intOrNull(req.query.get('limit')) || 60, 100);
      return list.slice(0, limit).map(clean);
    }],
    ['GET', /^\/api\/pros\/(\d+)$/, (req, id) => {
      const p = proById(Number(id));
      if (!p) fail(404, 'Professionista non trovato.');
      const v = clean(proView(p));
      const photos = st.photos.filter((ph) => ph.pro_id === p.user_id).sort((a, b) => a.id - b.id)
        .map(({ id, path, caption }) => ({ id, path, caption }));
      const reviews = st.reviews.filter((r) => r.pro_id === p.user_id)
        .sort((a, b) => (b.created_at > a.created_at ? 1 : b.created_at < a.created_at ? -1 : b.id - a.id))
        .map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, created_at: r.created_at, author: userById(r.user_id)?.name || '', user_id: r.user_id }));
      const distribution = [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: reviews.filter((r) => r.rating === s).length }));
      return { ...v, photos, reviews, distribution };
    }],

    ['POST', /^\/api\/pros\/(\d+)\/reviews$/, (req, id) => {
      requireAuth(req);
      const proId = Number(id);
      if (!proById(proId)) fail(404, 'Professionista non trovato.');
      if (proId === req.user.id) fail(400, 'Non puoi recensire te stesso.');
      const rating = parseInt(req.body.rating, 10);
      const title = str(req.body.title, 120);
      const body = str(req.body.body, 3000);
      if (!(rating >= 1 && rating <= 5)) fail(400, 'Seleziona un voto da 1 a 5 stelle.');
      if (body.length < 10) fail(400, 'Scrivi almeno qualche parola (10 caratteri).');
      const existing = st.reviews.find((r) => r.pro_id === proId && r.user_id === req.user.id);
      if (existing) Object.assign(existing, { rating, title, body, created_at: nowStr() });
      else st.reviews.push({ id: nextId('reviews'), pro_id: proId, user_id: req.user.id, rating, title, body, created_at: nowStr() });
      return [201, { ok: true }];
    }],
    ['DELETE', /^\/api\/reviews\/(\d+)$/, (req, id) => {
      requireAuth(req);
      const i = st.reviews.findIndex((r) => r.id === Number(id) && r.user_id === req.user.id);
      if (i < 0) fail(404, 'Recensione non trovata.');
      st.reviews.splice(i, 1);
      return { ok: true };
    }],

    ['PUT', /^\/api\/me\/profile$/, (req) => {
      requirePro(req);
      const b = req.body;
      const name = str(b.name, 80);
      const category = str(b.category, 40);
      const city = str(b.city, 80);
      if (name.length < 2) fail(400, 'Inserisci il nome.');
      if (!isCategory(category)) fail(400, 'Categoria non valida.');
      if (!city) fail(400, 'Indica la città.');
      const skills = (Array.isArray(b.skills) ? b.skills : []).map((s) => str(s, 40)).filter(Boolean).slice(0, 20);
      req.user.name = name;
      Object.assign(proById(req.user.id), {
        category, city, headline: str(b.headline, 120), bio: str(b.bio, 3000), skills: [...new Set(skills)],
        phone: str(b.phone, 30), hourly_rate: intOrNull(b.hourly_rate), years_experience: intOrNull(b.years_experience),
      });
      return { ok: true };
    }],
    ['POST', /^\/api\/me\/avatar$/, async (req) => {
      requirePro(req);
      const file = req.form?.get('avatar');
      if (!(file instanceof File)) fail(400, 'Carica un’immagine (JPG, PNG, WEBP, max 5MB).');
      const pro = proById(req.user.id);
      const old = pro.avatar;
      pro.avatar = await toDataUrl(file);
      if (!save()) { pro.avatar = old; fail(507, FULL); }
      return { avatar: pro.avatar };
    }],
    ['POST', /^\/api\/me\/photos$/, async (req) => {
      requirePro(req);
      const files = (req.form?.getAll('photos') || []).filter((f) => f instanceof File).slice(0, 10);
      if (!files.length) fail(400, 'Carica almeno un’immagine (JPG, PNG, WEBP, max 5MB).');
      const count = st.photos.filter((p) => p.pro_id === req.user.id).length;
      const room = Math.max(0, 30 - count);
      const added = [];
      for (const f of files.slice(0, room)) {
        const ph = { id: nextId('photos'), pro_id: req.user.id, path: await toDataUrl(f), caption: '', created_at: nowStr() };
        st.photos.push(ph);
        added.push(ph);
      }
      if (!save()) { st.photos = st.photos.filter((p) => !added.includes(p)); fail(507, FULL); }
      return [201, { ok: true, skipped: Math.max(0, files.length - room) }];
    }],
    ['PATCH', /^\/api\/me\/photos\/(\d+)$/, (req, id) => {
      requirePro(req);
      const ph = st.photos.find((p) => p.id === Number(id) && p.pro_id === req.user.id);
      if (ph) ph.caption = str(req.body.caption, 140);
      return { ok: true };
    }],
    ['DELETE', /^\/api\/me\/photos\/(\d+)$/, (req, id) => {
      requirePro(req);
      const i = st.photos.findIndex((p) => p.id === Number(id) && p.pro_id === req.user.id);
      if (i < 0) fail(404, 'Foto non trovata.');
      st.photos.splice(i, 1);
      return { ok: true };
    }],
    ['GET', /^\/api\/me\/reviews$/, (req) => {
      requireAuth(req);
      return st.reviews.filter((r) => r.user_id === req.user.id)
        .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
        .map((r) => ({ ...r, pro_name: userById(r.pro_id)?.name || '' }));
    }],

    ['POST', /^\/api\/pros\/(\d+)\/messages$/, (req, id) => {
      requireAuth(req);
      const proId = Number(id);
      if (!proById(proId)) fail(404, 'Professionista non trovato.');
      if (proId === req.user.id) fail(400, 'Non puoi scrivere a te stesso.');
      const body = str(req.body.body, 2000);
      if (!body) fail(400, 'Scrivi un messaggio.');
      let conv = st.conversations.find((c) => c.client_id === req.user.id && c.pro_id === proId);
      const isNew = !conv;
      if (!conv) {
        conv = { id: nextId('conversations'), client_id: req.user.id, pro_id: proId, created_at: nowStr(), updated_at: nowStr() };
        st.conversations.push(conv);
      }
      addMessage(conv.id, req.user.id, body);
      if (isNew) scheduleAutoReply(conv, req.user);
      return [201, { conversation_id: conv.id }];
    }],
    ['GET', /^\/api\/pros\/(\d+)\/conversation$/, (req, id) => {
      requireAuth(req);
      const c = st.conversations.find((x) => x.client_id === req.user.id && x.pro_id === Number(id));
      return { conversation_id: c?.id || null };
    }],
    ['GET', /^\/api\/conversations$/, (req) => {
      requireAuth(req);
      const uid = req.user.id;
      return st.conversations
        .filter((c) => c.client_id === uid || c.pro_id === uid)
        .sort((a, b) => (b.updated_at > a.updated_at ? 1 : b.updated_at < a.updated_at ? -1 : b.id - a.id))
        .map((c) => {
          const iAmClient = c.client_id === uid;
          const otherId = iAmClient ? c.pro_id : c.client_id;
          const msgs = st.messages.filter((m) => m.conversation_id === c.id);
          const last = msgs.reduce((a, m) => (!a || m.id > a.id ? m : a), null);
          const otherCategory = iAmClient ? proById(c.pro_id)?.category : null;
          return {
            id: c.id, client_id: c.client_id, pro_id: c.pro_id, updated_at: c.updated_at,
            other_name: userById(otherId)?.name || '', other_id: otherId,
            other_avatar: proById(otherId)?.avatar || null, other_category: otherCategory || null,
            last_body: last?.body ?? null, last_sender: last?.sender_id ?? null, last_at: last?.created_at ?? null,
            unread: msgs.filter((m) => m.sender_id !== uid && !m.read_at).length,
            i_am: iAmClient ? 'client' : 'pro',
            other_category_name: CATEGORIES.find((x) => x.id === otherCategory)?.name || null,
          };
        });
    }],
    ['GET', /^\/api\/conversations\/(\d+)\/messages$/, (req, id) => {
      requireAuth(req);
      const conv = convFor(id, req.user.id);
      if (!conv) fail(404, 'Conversazione non trovata.');
      const after = intOrNull(req.query.get('after')) || 0;
      const all = st.messages.filter((m) => m.conversation_id === conv.id).sort((a, b) => a.id - b.id);
      const messages = all.filter((m) => m.id > after).map(({ id, sender_id, body, created_at, read_at }) => ({ id, sender_id, body, created_at, read_at }));
      const now = nowStr();
      all.forEach((m) => { if (m.sender_id !== req.user.id && !m.read_at) m.read_at = now; });
      const lastRead = all.filter((m) => m.sender_id === req.user.id && m.read_at).reduce((mx, m) => Math.max(mx, m.id), 0);
      return { messages, last_read_id: lastRead };
    }],
    ['POST', /^\/api\/conversations\/(\d+)\/messages$/, (req, id) => {
      requireAuth(req);
      const conv = convFor(id, req.user.id);
      if (!conv) fail(404, 'Conversazione non trovata.');
      const body = str(req.body.body, 2000);
      if (!body) fail(400, 'Scrivi un messaggio.');
      return [201, addMessage(conv.id, req.user.id, body)];
    }],
    ['GET', /^\/api\/messages\/unread$/, (req) => {
      requireAuth(req);
      const uid = req.user.id;
      const mine = new Set(st.conversations.filter((c) => c.client_id === uid || c.pro_id === uid).map((c) => c.id));
      return { unread: st.messages.filter((m) => mine.has(m.conversation_id) && m.sender_id !== uid && !m.read_at).length };
    }],
  ];

  // Nella demo nessun professionista vero risponde: alla prima richiesta arriva una risposta automatica.
  function scheduleAutoReply(conv, client) {
    const pro = userById(conv.pro_id);
    setTimeout(() => {
      if (!st.conversations.includes(conv)) return;
      const first = (client.name || '').split(' ')[0];
      addMessage(conv.id, conv.pro_id,
        `Ciao ${first}, grazie per avermi scritto! Ti rispondo al più presto con tutti i dettagli.\n— ${pro.name}\n\n(Risposta automatica della demo. Per rispondere tu come professionista, entra con un account professionista.)`);
      save();
    }, 3000);
  }

  /* ---------- fetch ---------- */

  const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  window.fetch = async function (input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const path = url.pathname.replace(/^.*?(\/api\/)/, '/api/');
    if (!path.startsWith('/api/')) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    const req = { query: url.searchParams, body: {}, form: null, user: currentUser() };
    if (init.body instanceof FormData) req.form = init.body;
    else if (typeof init.body === 'string') { try { req.body = JSON.parse(init.body); } catch { req.body = {}; } }

    await new Promise((r) => setTimeout(r, 40)); // un minimo di latenza, come in rete
    for (const [m, re, handler] of routes) {
      const match = method === m && path.match(re);
      if (!match) continue;
      try {
        let out = await handler(req, ...match.slice(1));
        const [status, data] = Array.isArray(out) && typeof out[0] === 'number' ? out : [200, out];
        save();
        return json(status, data);
      } catch (e) {
        if (e instanceof HttpError) return json(e.status, { error: e.message });
        console.error(e);
        return json(500, { error: 'Errore della demo.' });
      }
    }
    return json(404, { error: 'Not found' });
  };

  /* ---------- barra della demo ---------- */

  function demoBar() {
    const bar = document.createElement('div');
    bar.className = 'demo-bar';
    bar.innerHTML = `<div class="container demo-bar-inner">
      <span><strong>Versione di prova</strong> · i dati restano solo nel tuo browser</span>
      <span class="demo-actions"><span class="demo-as">Entra come:</span>
        <button type="button" data-as="cliente1@demo.it">Cliente</button>
        <button type="button" data-as="pro@demo.it">Professionista</button>
        <button type="button" data-reset>Ripristina</button></span></div>`;
    document.body.prepend(bar);
    bar.addEventListener('click', async (e) => {
      const as = e.target.closest('[data-as]');
      if (as) {
        const u = st.users.find((x) => x.email === as.dataset.as);
        st.session = u.id;
        save();
        window.dispatchEvent(new CustomEvent('proadvisor:session', { detail: { to: '/messaggi' } }));
      }
      if (e.target.closest('[data-reset]')) {
        st = freshState();
        save();
        window.dispatchEvent(new CustomEvent('proadvisor:session', { detail: { to: '/', message: 'Demo ripristinata.' } }));
      }
    });
  }
  if (document.body) demoBar();
  else document.addEventListener('DOMContentLoaded', demoBar);
})();
