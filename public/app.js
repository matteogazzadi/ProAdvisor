/* ProAdvisor — single page app (vanilla JS) */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $('#app');

const state = { user: null, categories: [], unread: 0 };

/* ---------- helpers ---------- */

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(url, opts = {}) {
  const init = { credentials: 'same-origin', ...opts };
  if (opts.body && !(opts.body instanceof FormData)) {
    init.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Qualcosa è andato storto.');
  return data;
}

function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${type}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.className = 'toast'), 3200);
}

const GRADIENTS = [
  ['#ff5a3c', '#ff8a3d'], ['#0d9488', '#34d399'], ['#4f46e5', '#818cf8'], ['#db2777', '#f472b6'],
  ['#0369a1', '#38bdf8'], ['#7c3aed', '#c084fc'], ['#b45309', '#fbbf24'], ['#15803d', '#86efac'],
];
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
function avatar(name, src, seed = 0) {
  if (src) return `<span class="avatar"><img src="${esc(src)}" alt="${esc(name)}" loading="lazy"></span>`;
  const [a, b] = GRADIENTS[Math.abs(seed) % GRADIENTS.length];
  return `<span class="avatar" style="background:linear-gradient(135deg,${a},${b})">${esc(initials(name))}</span>`;
}
const nameSeed = (s) => [...String(s)].reduce((h, c) => h + c.charCodeAt(0), 0);

const STAR_PATH = 'M12 2.5l2.94 6.1 6.56.9-4.8 4.6 1.2 6.6L12 17.6l-5.9 3.1 1.2-6.6-4.8-4.6 6.56-.9z';
let starUid = 0;
function stars(value, size = 16) {
  let out = '';
  for (let i = 1; i <= 5; i++) {
    const fill = Math.max(0, Math.min(1, value - (i - 1)));
    const id = `sg${++starUid}`;
    out += `<svg class="star" viewBox="0 0 24 24" style="width:${size}px;height:${size}px">
      <defs><linearGradient id="${id}"><stop offset="${fill * 100}%" stop-color="var(--star)"/><stop offset="${fill * 100}%" stop-color="#e2e8f0"/></linearGradient></defs>
      <path d="${STAR_PATH}" fill="url(#${id})"/></svg>`;
  }
  return `<span class="stars" aria-label="${value} su 5">${out}</span>`;
}
function ratingInline(avg, count) {
  if (!count) return `<span class="rating"><span class="count">Nessuna recensione</span></span>`;
  return `<span class="rating">${stars(avg)} ${avg.toFixed(1)} <span class="count">(${count})</span></span>`;
}

const fmtDate = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const catById = (id) => state.categories.find((c) => c.id === id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const RATING_LABELS = ['', 'Pessimo', 'Scarso', 'Nella media', 'Molto buono', 'Eccellente'];

/* ---------- router ---------- */

const routes = [
  [/^\/$/, homePage],
  [/^\/cerca$/, searchPage],
  [/^\/pro\/(\d+)$/, profilePage],
  [/^\/accedi$/, loginPage],
  [/^\/registrati$/, registerPage],
  [/^\/dashboard$/, dashboardPage],
  [/^\/messaggi$/, messagesPage],
  [/^\/messaggi\/(\d+)$/, messagesPage],
];

// Nella demo incorporata (pagina su claude.ai) l'URL reale non può cambiare:
// il percorso corrente vive in memoria e la cronologia usa history.state.
const MEMORY_ROUTER = !!window.PROADVISOR_DEMO;
let memoryUrl = '/';
function here() {
  if (!MEMORY_ROUTER) return location;
  const u = new URL(memoryUrl, 'http://demo.local');
  return { pathname: u.pathname, search: u.search, hash: u.hash };
}

function navigate(url, { replace = false } = {}) {
  if (MEMORY_ROUTER) {
    memoryUrl = url;
    try { history[replace ? 'replaceState' : 'pushState']({ url }, ''); } catch { /* cronologia non disponibile */ }
  } else if (replace) history.replaceState({}, '', url);
  else history.pushState({}, '', url);
  render();
}

// Finestra di conferma nella pagina (confirm() è bloccato nelle pagine incorporate).
function confirmDialog(message, okLabel = 'Elimina') {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `<div class="modal fade-in" role="alertdialog" aria-modal="true" style="max-width:420px">
      <h2 style="font-size:1.2rem">${esc(message)}</h2>
      <p class="muted small">L'operazione non si può annullare.</p>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px">
        <button type="button" class="btn btn-ghost" data-no>Annulla</button>
        <button type="button" class="btn btn-primary" data-yes>${esc(okLabel)}</button></div></div>`;
    document.body.appendChild(wrap);
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => e.key === 'Escape' && done(false);
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-yes]')) done(true);
      else if (e.target === wrap || e.target.closest('[data-no]')) done(false);
    });
    wrap.querySelector('[data-yes]').focus();
  });
}

async function render() {
  const loc = here();
  const path = loc.pathname;
  const params = new URLSearchParams(loc.search);
  clearPageTimers();
  document.body.classList.remove('chat-mode');
  renderNav();
  for (const [re, page] of routes) {
    const m = path.match(re);
    if (m) {
      try {
        await page(params, ...m.slice(1));
      } catch (e) {
        app.innerHTML = errorView(e.message);
      }
      app.focus({ preventScroll: true });
      if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView();
      return;
    }
  }
  app.innerHTML = errorView('Pagina non trovata.');
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
  e.preventDefault();
  if (a.getAttribute('href') !== here().pathname + here().search) {
    navigate(a.getAttribute('href'));
    window.scrollTo({ top: 0 });
  }
});
window.addEventListener('popstate', (e) => {
  if (MEMORY_ROUTER) memoryUrl = e.state?.url || '/';
  render();
});

function errorView(msg) {
  return `<div class="container section"><div class="empty fade-in"><div class="big">🧭</div><h2>${esc(msg)}</h2>
    <p class="muted">Torna alla home e riprova.</p><a class="btn btn-primary" href="/" data-link>Vai alla home</a></div></div>`;
}

function renderNav() {
  const u = state.user;
  $('#nav').innerHTML = u
    ? `<a class="navlink hide-sm" href="/cerca" data-link>Cerca</a>
       <a class="navlink nav-msg" href="/messaggi" data-link title="Messaggi">💬<span class="hide-sm"> Messaggi</span>
         <span class="badge" id="unreadBadge" ${state.unread ? '' : 'hidden'}>${state.unread > 99 ? '99+' : state.unread}</span></a>
       <a class="user-chip" href="/dashboard" data-link title="${u.role === 'pro' ? 'Il mio profilo' : 'Il mio account'}">
         ${avatar(u.name, null, u.id)}<span class="name">${esc(u.name.split(' ')[0])}</span></a>
       <a class="navlink" href="#" id="logout">Esci</a>`
    : `<a class="navlink hide-sm" href="/cerca" data-link>Cerca</a>
       <a class="navlink" href="/accedi" data-link>Accedi</a>
       <a class="btn btn-dark btn-sm" href="/registrati?ruolo=pro" data-link><span class="hide-sm">Sei un professionista?</span><span class="show-sm">Sei un pro?</span></a>`;
  $('#logout')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.unread = 0;
    toast('A presto!');
    navigate('/');
  });
}

/* ---------- componenti ---------- */

function proCard(p) {
  const cat = catById(p.category);
  return `<a class="pro-card fade-in" href="/pro/${p.id}" data-link>
    <div class="cover">${p.cover ? `<img src="${esc(p.cover)}" alt="" loading="lazy">` : ''}
      <span class="tag">${cat?.icon || ''} ${esc(p.category_name)}</span></div>
    <div class="body">
      <div class="who">${avatar(p.name, p.avatar, p.id)}</div>
      <h3>${esc(p.name)} ${p.verified ? '<span class="verified" title="Profilo verificato">✔</span>' : ''}</h3>
      ${ratingInline(p.avg_rating, p.review_count)}
      <p class="headline">${esc(p.headline || 'Professionista su ProAdvisor')}</p>
      <div class="meta"><span>📍 ${esc(p.city)}</span>${p.hourly_rate ? `<span>💶 da ${p.hourly_rate}€/h</span>` : ''}
        ${p.years_experience ? `<span>🏅 ${p.years_experience} anni</span>` : ''}</div>
    </div></a>`;
}

function skeletonCards(n = 6) {
  return Array.from({ length: n }, () => `<div class="skeleton" style="height:320px"></div>`).join('');
}

function categoryOptions(selected = '', placeholder = 'Tutte le categorie') {
  return `<option value="">${placeholder}</option>` +
    state.categories.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('');
}

function searchBar(params = new URLSearchParams()) {
  return `<form class="searchbar" id="searchForm" role="search">
    <div class="sb-field"><span class="sb-icon">🔎</span><div><label for="sq">Cosa ti serve?</label>
      <input id="sq" name="q" placeholder="Es. perdita lavandino, trasloco…" value="${esc(params.get('q') || '')}"></div></div>
    <div class="sb-field"><span class="sb-icon">🧰</span><div><label for="scat">Categoria</label>
      <select id="scat" name="category">${categoryOptions(params.get('category') || '')}</select></div></div>
    <div class="sb-field"><span class="sb-icon">📍</span><div><label for="scity">Dove?</label>
      <input id="scity" name="city" list="cityList" placeholder="Città" value="${esc(params.get('city') || '')}"></div></div>
    <datalist id="cityList"></datalist>
    <button class="btn btn-primary" type="submit">Cerca</button>
  </form>`;
}

function bindSearchBar() {
  const form = $('#searchForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const p = new URLSearchParams();
    for (const [k, v] of fd) if (String(v).trim()) p.set(k, String(v).trim());
    navigate('/cerca' + (p.toString() ? '?' + p : ''));
  });
  api('/api/cities').then((cities) => {
    $('#cityList').innerHTML = cities.map((c) => `<option value="${esc(c)}">`).join('');
  });
}

/* ---------- pagine ---------- */

async function homePage() {
  document.title = 'ProAdvisor — Trova professionisti di fiducia vicino a te';
  app.innerHTML = `
  <section class="hero">
    <div class="container">
      <span class="hero-badge">⭐ Recensioni vere di clienti reali</span>
      <h1>Il professionista giusto, <em>scelto da chi l’ha già provato.</em></h1>
      <p class="lead">Idraulici, elettricisti, facchini e artigiani della tua città. Confronta voti, foto dei lavori e competenze, poi contatta chi ti convince.</p>
      ${searchBar()}
      <div class="hero-stats" id="stats"></div>
    </div>
  </section>

  <section class="container">
    <div class="cats" id="cats"></div>
  </section>

  <section class="section container">
    <div class="section-head"><div><div class="eyebrow">I più votati</div><h2>Professionisti consigliati</h2>
      <p class="muted">Selezionati in base a voti e numero di recensioni.</p></div>
      <a class="btn btn-ghost" href="/cerca" data-link>Vedi tutti →</a></div>
    <div class="pro-grid" id="topPros">${skeletonCards(4)}</div>
  </section>

  <section class="section container" style="padding-top:0">
    <div class="section-head"><div><div class="eyebrow">Come funziona</div><h2>Semplice come chiedere a un amico</h2></div></div>
    <div class="steps">
      <div class="step"><div class="num">1</div><h3>Cerca</h3><p class="muted">Scegli la categoria e la tua città: trovi subito chi lavora nella tua zona.</p></div>
      <div class="step"><div class="num">2</div><h3>Confronta</h3><p class="muted">Leggi le recensioni, guarda le foto dei lavori fatti e le competenze di ognuno.</p></div>
      <div class="step"><div class="num">3</div><h3>Contatta e vota</h3><p class="muted">Chiama il professionista e, a lavoro finito, lascia il tuo voto per aiutare gli altri.</p></div>
    </div>
  </section>

  <section class="container" style="padding-bottom:80px">
    <div class="cta-band">
      <div><h2>Sei un professionista?</h2>
        <p>Crea il tuo profilo gratis, mostra le foto dei tuoi lavori e fatti trovare da nuovi clienti nella tua zona.</p></div>
      <a class="btn" href="/registrati?ruolo=pro" data-link>Crea il profilo gratis →</a>
    </div>
  </section>`;

  bindSearchBar();

  $('#cats').innerHTML = state.categories
    .map((c) => `<a class="cat fade-in" href="/cerca?category=${c.id}" data-link><span class="cat-icon">${c.icon}</span>
      <strong>${esc(c.name)}</strong><span>${plural(c.count, 'professionista', 'professionisti')}</span></a>`)
    .join('');

  const [stats, top] = await Promise.all([api('/api/stats'), api('/api/pros?sort=rating&limit=8')]);
  $('#stats').innerHTML = `
    <div><strong>${stats.pros}</strong><span>professionisti</span></div>
    <div><strong>${stats.reviews}</strong><span>recensioni</span></div>
    <div><strong>${stats.cities}</strong><span>città</span></div>`;
  $('#topPros').innerHTML = top.length
    ? top.map(proCard).join('')
    : `<div class="empty" style="grid-column:1/-1"><div class="big">🛠️</div><h3>Ancora nessun professionista</h3>
       <a class="btn btn-primary" href="/registrati?ruolo=pro" data-link>Registrati per primo</a></div>`;
}

async function searchPage(params) {
  const cat = catById(params.get('category'));
  document.title = `${cat ? cat.name : 'Professionisti'}${params.get('city') ? ' a ' + params.get('city') : ''} — ProAdvisor`;
  const minRating = params.get('minRating') || '';
  const sort = params.get('sort') || 'rating';

  app.innerHTML = `
  <div class="container page-head">
    ${searchBar(params)}
  </div>
  <div class="container search-layout" style="margin-top:28px">
    <aside class="filters">
      <h3>Categoria</h3>
      <div class="filter-cats">
        <button data-cat="" class="${!cat ? 'active' : ''}"><span>Tutte</span><span></span></button>
        ${state.categories.map((c) => `<button data-cat="${c.id}" class="${cat?.id === c.id ? 'active' : ''}"><span>${c.icon} ${esc(c.name)}</span><span>${c.count}</span></button>`).join('')}
      </div>
      <h3>Valutazione minima</h3>
      <div class="rating-filter">
        ${[['', 'Tutte'], ['3', '3+ ★'], ['4', '4+ ★'], ['4.5', '4.5+ ★']].map(([v, l]) => `<button data-rating="${v}" class="${minRating === v ? 'active' : ''}">${l}</button>`).join('')}
      </div>
    </aside>
    <section>
      <div class="results-bar">
        <div><h1 style="font-size:1.5rem;margin:0">${cat ? `${cat.icon} ${esc(cat.name)}` : 'Tutti i professionisti'}${params.get('city') ? ` a ${esc(params.get('city'))}` : ''}</h1>
          <span class="muted small" id="count">Caricamento…</span></div>
        <select class="input" id="sort">
          ${[['rating', 'Più votati'], ['reviews', 'Più recensiti'], ['price', 'Prezzo più basso'], ['recent', 'Nuovi iscritti']]
            .map(([v, l]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="pro-grid" id="results">${skeletonCards(6)}</div>
    </section>
  </div>`;

  bindSearchBar();
  const update = (key, value) => {
    const p = new URLSearchParams(here().search);
    value ? p.set(key, value) : p.delete(key);
    navigate('/cerca?' + p);
  };
  $$('.filter-cats button').forEach((b) => b.addEventListener('click', () => update('category', b.dataset.cat)));
  $$('.rating-filter button').forEach((b) => b.addEventListener('click', () => update('minRating', b.dataset.rating)));
  $('#sort').addEventListener('change', (e) => update('sort', e.target.value));

  const pros = await api('/api/pros?' + params);
  $('#count').textContent = plural(pros.length, 'risultato', 'risultati');
  $('#results').innerHTML = pros.length
    ? pros.map(proCard).join('')
    : `<div class="empty" style="grid-column:1/-1"><div class="big">🔍</div><h3>Nessun professionista trovato</h3>
       <p class="muted">Prova a cambiare città, categoria o parole chiave.</p>
       <a class="btn btn-ghost" href="/cerca" data-link>Azzera filtri</a></div>`;
}

async function profilePage(_params, id) {
  app.innerHTML = `<div class="container" style="padding:40px 0"><div class="skeleton" style="height:380px"></div></div>`;
  const p = await api('/api/pros/' + id);
  const cat = catById(p.category);
  document.title = `${p.name} — ${p.category_name} a ${p.city} | ProAdvisor`;
  const u = state.user;
  const myReview = u && p.reviews.find((r) => r.user_id === u.id);
  const isMe = u && u.id === p.id;
  const photos = p.photos;

  const gallery = photos.length
    ? `<div class="gallery-hero n${Math.min(photos.length, 5)}">${photos.slice(0, 5).map((ph, i) => `<button data-photo="${i}" aria-label="Apri foto">
        <img src="${esc(ph.path)}" alt="${esc(ph.caption)}">
        ${i === 4 && photos.length > 5 ? `<span class="more">+${photos.length - 5} foto</span>` : ''}</button>`).join('')}</div>`
    : `<div class="gallery-empty"></div>`;

  const reviewForm = !u
    ? `<div class="empty" style="box-shadow:none;background:var(--bg);padding:30px"><h3>Hai lavorato con ${esc(p.name.split(' ')[0])}?</h3>
        <p class="muted">Accedi per lasciare un voto e aiutare altri clienti.</p>
        <a class="btn btn-primary" href="/accedi?next=/pro/${p.id}" data-link>Accedi per recensire</a></div>`
    : isMe
      ? `<p class="muted">Questo è il tuo profilo: non puoi recensirti. <a href="/dashboard" data-link style="color:var(--accent);font-weight:700">Modifica il profilo →</a></p>`
      : `<form id="reviewForm">
          <h3>${myReview ? 'Modifica la tua recensione' : 'Lascia una recensione'}</h3>
          <div id="reviewError"></div>
          <div class="field"><label>Il tuo voto</label>
            <div><span class="star-input" id="starInput">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-v="${n}" aria-label="${n} stelle"><svg viewBox="0 0 24 24"><path d="${STAR_PATH}" fill="#e2e8f0"/></svg></button>`).join('')}</span>
            <span class="star-label" id="starLabel"></span></div></div>
          <div class="field"><label for="rtitle">Titolo</label><input class="input" id="rtitle" name="title" maxlength="120" placeholder="Riassumi la tua esperienza" value="${esc(myReview?.title || '')}"></div>
          <div class="field"><label for="rbody">La tua esperienza</label><textarea class="input" id="rbody" name="body" maxlength="3000" placeholder="Com’è andato il lavoro? Puntualità, qualità, prezzo…">${esc(myReview?.body || '')}</textarea></div>
          <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-primary" type="submit">${myReview ? 'Aggiorna recensione' : 'Pubblica recensione'}</button>
          ${myReview ? `<button class="btn btn-danger" type="button" id="deleteReview">Elimina</button>` : ''}</div>
        </form>`;

  app.innerHTML = `
  <section class="profile-hero">
    <div class="container">
      ${gallery}
      <div class="profile-head fade-in">
        ${avatar(p.name, p.avatar, p.id)}
        <div>
          <h1>${esc(p.name)}</h1>
          <div class="sub">
            <span class="chip chip-teal">${cat?.icon || ''} ${esc(p.category_name)}</span>
            <span>📍 ${esc(p.city)}</span>
            ${ratingInline(p.avg_rating, p.review_count)}
            ${p.verified ? '<span class="verified">✔ Verificato</span>' : ''}
          </div>
        </div>
        <div class="actions">
          <button class="btn btn-ghost" type="button" id="goReviews">⭐ Recensisci</button>
          ${isMe ? '' : `<button class="btn btn-dark" type="button" data-write>💬 Scrivi</button>`}
          ${p.phone ? `<a class="btn btn-primary" href="tel:${esc(p.phone.replace(/\s/g, ''))}">📞 Chiama</a>` : ''}
        </div>
      </div>
    </div>
  </section>

  <div class="container profile-layout">
    <div>
      <div class="card fade-in">
        <h2>${esc(p.headline || 'Chi sono')}</h2>
        <p class="bio">${esc(p.bio || 'Questo professionista non ha ancora aggiunto una descrizione.')}</p>
        ${p.skills.length ? `<h3 style="font-size:1rem;margin-top:22px">Competenze</h3><div class="chips">${p.skills.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>` : ''}
      </div>

      ${photos.length ? `<div class="card fade-in"><h2>Lavori realizzati <span class="muted small">(${photos.length})</span></h2>
        <div class="photo-grid">${photos.map((ph, i) => `<button data-photo="${i}"><img src="${esc(ph.path)}" alt="${esc(ph.caption)}" loading="lazy"></button>`).join('')}</div></div>` : ''}

      <div class="card fade-in" id="recensioni">
        <h2>Recensioni</h2>
        <div class="rating-summary">
          <div class="score"><strong>${p.review_count ? p.avg_rating.toFixed(1) : '–'}</strong>${stars(p.avg_rating, 20)}
            <div class="muted small">${plural(p.review_count, 'recensione', 'recensioni')}</div></div>
          <div class="bars">${p.distribution.map((d) => `<div class="bar-row"><span>${d.stars} stelle</span>
            <span class="bar"><i style="width:${p.review_count ? (d.count / p.review_count) * 100 : 0}%"></i></span><span>${d.count}</span></div>`).join('')}</div>
        </div>
        <div>${p.reviews.length ? p.reviews.map((r) => `
          <article class="review">
            <div class="review-head">${avatar(r.author, null, nameSeed(r.author))}
              <div><strong>${esc(r.author)}</strong><div class="muted small">${fmtDate(r.created_at)}</div></div></div>
            ${stars(r.rating)}
            ${r.title ? `<h4>${esc(r.title)}</h4>` : ''}
            <p>${esc(r.body)}</p>
          </article>`).join('') : '<p class="muted" style="padding:18px 0">Nessuna recensione ancora. Sii il primo!</p>'}</div>
        <div style="margin-top:26px;padding-top:24px;border-top:1px solid var(--line)">${reviewForm}</div>
      </div>
    </div>

    <aside class="card side-card fade-in">
      ${p.hourly_rate ? `<div class="price">${p.hourly_rate}€ <small>/ ora indicativa</small></div>` : `<div class="price" style="font-size:1.3rem">Preventivo su richiesta</div>`}
      <ul class="facts">
        <li><span>🧰</span>${esc(p.category_name)}</li>
        <li><span>📍</span>${esc(p.city)} e dintorni</li>
        ${p.years_experience ? `<li><span>🏅</span>${p.years_experience} anni di esperienza</li>` : ''}
        <li><span>⭐</span>${p.review_count ? `${p.avg_rating.toFixed(1)} su 5 · ${plural(p.review_count, 'recensione', 'recensioni')}` : 'Nessuna recensione'}</li>
        <li><span>🗓️</span>Su ProAdvisor dal ${new Date(p.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</li>
      </ul>
      ${isMe ? '' : `<button class="btn btn-dark" style="width:100%;margin-bottom:10px" type="button" data-write>💬 Invia un messaggio</button>`}
      ${p.phone ? `<a class="btn btn-primary" style="width:100%" href="tel:${esc(p.phone.replace(/\s/g, ''))}">📞 ${esc(p.phone)}</a>` : '<p class="muted small">Nessun contatto telefonico pubblicato.</p>'}
    </aside>
  </div>`;

  $('#goReviews').addEventListener('click', () => $('#recensioni').scrollIntoView({ behavior: 'smooth' }));
  $$('[data-write]').forEach((b) => b.addEventListener('click', () => startConversation(p)));
  $$('[data-photo]').forEach((b) => b.addEventListener('click', () => openLightbox(photos, Number(b.dataset.photo))));

  const form = $('#reviewForm');
  if (form) {
    let rating = myReview?.rating || 0;
    const paint = (v) => {
      $$('#starInput path').forEach((path, i) => path.setAttribute('fill', i < v ? 'var(--star)' : '#e2e8f0'));
      $('#starLabel').textContent = RATING_LABELS[v] || '';
    };
    paint(rating);
    $$('#starInput button').forEach((b) => {
      b.addEventListener('mouseenter', () => paint(+b.dataset.v));
      b.addEventListener('click', () => { rating = +b.dataset.v; paint(rating); });
    });
    $('#starInput').addEventListener('mouseleave', () => paint(rating));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        await api(`/api/pros/${p.id}/reviews`, { method: 'POST', body: { rating, title: form.title.value, body: form.body.value } });
        toast('Grazie! La tua recensione è stata pubblicata.');
        await profilePage(null, id);
        $('#recensioni').scrollIntoView({ behavior: 'smooth' });
      } catch (err) {
        $('#reviewError').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
        btn.disabled = false;
      }
    });
    $('#deleteReview')?.addEventListener('click', async () => {
      if (!(await confirmDialog('Eliminare la tua recensione?'))) return;
      await api('/api/reviews/' + myReview.id, { method: 'DELETE' });
      toast('Recensione eliminata.');
      profilePage(null, id);
    });
  }
}

function openLightbox(photos, index) {
  const lb = $('#lightbox');
  const show = () => {
    const ph = photos[index];
    lb.innerHTML = `<div><img src="${esc(ph.path)}" alt="${esc(ph.caption)}">${ph.caption ? `<div class="cap">${esc(ph.caption)}</div>` : ''}
      <div class="cap muted small">${index + 1} / ${photos.length}</div></div>
      <button class="lb-btn lb-close" aria-label="Chiudi">✕</button>
      ${photos.length > 1 ? `<button class="lb-btn lb-prev" aria-label="Precedente">‹</button><button class="lb-btn lb-next" aria-label="Successiva">›</button>` : ''}`;
  };
  const move = (d) => { index = (index + d + photos.length) % photos.length; show(); };
  const close = () => { lb.hidden = true; document.removeEventListener('keydown', onKey); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowRight') move(1);
    if (e.key === 'ArrowLeft') move(-1);
  };
  lb.onclick = (e) => {
    if (e.target.closest('.lb-next')) return move(1);
    if (e.target.closest('.lb-prev')) return move(-1);
    if (e.target === lb || e.target.closest('.lb-close')) close();
  };
  document.addEventListener('keydown', onKey);
  show();
  lb.hidden = false;
}

/* ---------- auth ---------- */

function loginPage(params) {
  document.title = 'Accedi — ProAdvisor';
  const next = params.get('next') || '/';
  app.innerHTML = `
  <div class="auth-wrap"><div class="auth-card fade-in">
    <h1>Bentornato 👋</h1>
    <p class="muted">Accedi per lasciare recensioni o gestire il tuo profilo.</p>
    <form id="loginForm">
      <div id="formError"></div>
      <div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label for="password">Password</label><input class="input" id="password" name="password" type="password" required autocomplete="current-password"></div>
      <button class="btn btn-primary" style="width:100%" type="submit">Accedi</button>
    </form>
    <p class="muted small" style="text-align:center;margin-top:18px">Non hai un account? <a href="/registrati${next !== '/' ? '?next=' + encodeURIComponent(next) : ''}" data-link style="color:var(--accent);font-weight:700">Registrati</a></p>
    <div class="demo-box"><strong>Account demo</strong> (password <code>password</code>):<br>
      Cliente: <code>cliente1@demo.it</code> · Professionista: <code>pro@demo.it</code></div>
  </div></div>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const { user } = await api('/api/auth/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } });
      state.user = user;
      refreshUnread();
      toast(`Ciao ${user.name.split(' ')[0]}!`);
      navigate(next.startsWith('/') ? next : '/');
    } catch (err) {
      $('#formError').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
    }
  });
}

function registerPage(params) {
  document.title = 'Registrati — ProAdvisor';
  let role = params.get('ruolo') === 'pro' ? 'pro' : 'client';
  const next = params.get('next');

  app.innerHTML = `
  <div class="auth-wrap"><div class="auth-card fade-in">
    <h1>Crea il tuo account</h1>
    <p class="muted">Gratis, in meno di un minuto.</p>
    <div class="role-switch">
      <button type="button" data-role="client"><span class="emoji">🏠</span><strong>Cerco un professionista</strong><span>Trova, confronta e lascia voti</span></button>
      <button type="button" data-role="pro"><span class="emoji">🛠️</span><strong>Sono un professionista</strong><span>Crea il profilo e ricevi clienti</span></button>
    </div>
    <form id="registerForm">
      <div id="formError"></div>
      <div class="field"><label for="name" id="nameLabel">Nome e cognome</label><input class="input" id="name" name="name" required autocomplete="name"></div>
      <div class="pro-only grid-2">
        <div class="field"><label for="category">Categoria</label><select class="input" id="category" name="category">${categoryOptions('', 'Scegli…')}</select></div>
        <div class="field"><label for="city">Città</label><input class="input" id="city" name="city" placeholder="Es. Milano"></div>
      </div>
      <div class="field"><label for="email">Email</label><input class="input" id="email" name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label for="password">Password</label><input class="input" id="password" name="password" type="password" minlength="6" required autocomplete="new-password">
        <span class="hint">Almeno 6 caratteri.</span></div>
      <button class="btn btn-primary" style="width:100%" type="submit" id="regBtn"></button>
    </form>
    <p class="muted small" style="text-align:center;margin-top:18px">Hai già un account? <a href="/accedi" data-link style="color:var(--accent);font-weight:700">Accedi</a></p>
  </div></div>`;

  const setRole = (r) => {
    role = r;
    $$('.role-switch button').forEach((b) => b.classList.toggle('active', b.dataset.role === r));
    $$('.pro-only').forEach((el) => el.classList.toggle('hidden', r !== 'pro'));
    $('#nameLabel').textContent = r === 'pro' ? 'Nome o ragione sociale' : 'Nome e cognome';
    $('#regBtn').textContent = r === 'pro' ? 'Crea il profilo professionale' : 'Crea account';
  };
  $$('.role-switch button').forEach((b) => b.addEventListener('click', () => setRole(b.dataset.role)));
  setRole(role);

  $('#registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const { user } = await api('/api/auth/register', {
        method: 'POST',
        body: { role, name: f.name.value, email: f.email.value, password: f.password.value, category: f.category.value, city: f.city.value },
      });
      state.user = user;
      await loadCategories();
      if (role === 'pro') {
        toast('Profilo creato! Completalo con foto e competenze.');
        navigate('/dashboard');
      } else {
        toast('Benvenuto su ProAdvisor!');
        navigate(next && next.startsWith('/') ? next : '/');
      }
    } catch (err) {
      $('#formError').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
    }
  });
}

/* ---------- dashboard ---------- */

const SKILL_SUGGESTIONS = {
  idraulico: ['Perdite', 'Caldaie', 'Scarichi otturati', 'Bagni completi', 'Pronto intervento', 'Rubinetteria'],
  elettricista: ['Impianti civili', 'Domotica', 'Certificazioni', 'Quadri elettrici', 'Illuminazione LED', 'Wallbox'],
  facchino: ['Traslochi', 'Sgomberi', 'Montaggio mobili', 'Furgone con autista', 'Imballaggio'],
  imbianchino: ['Tinteggiatura', 'Stucco veneziano', 'Cartongesso', 'Trattamento muffa'],
  muratore: ['Ristrutturazioni', 'Demolizioni', 'Massetti', 'Intonaci'],
  falegname: ['Mobili su misura', 'Restauro', 'Porte', 'Parquet'],
  giardiniere: ['Potature', 'Prati', 'Irrigazione', 'Siepi'],
  fabbro: ['Apertura porte', 'Serrature', 'Cancelli', 'Inferriate'],
  pulizie: ['Pulizie domestiche', 'Uffici', 'Post-cantiere', 'Vetri'],
  climatizzazione: ['Installazione', 'Manutenzione', 'Pompe di calore', 'Ricarica gas'],
  'tecnico-pc': ['Riparazione PC', 'Reti Wi-Fi', 'Recupero dati', 'Stampanti'],
  piastrellista: ['Gres porcellanato', 'Grandi formati', 'Mosaico', 'Resina'],
};

async function dashboardPage() {
  if (!state.user) return navigate('/accedi?next=/dashboard', { replace: true });
  if (state.user.role === 'pro') return proDashboard();
  return clientDashboard();
}

async function clientDashboard() {
  document.title = 'Il mio account — ProAdvisor';
  const reviews = await api('/api/me/reviews');
  app.innerHTML = `
  <div class="container page-head"><div class="eyebrow">Il mio account</div><h1>Ciao ${esc(state.user.name.split(' ')[0])} 👋</h1>
    <p class="muted">Qui trovi le recensioni che hai lasciato.</p></div>
  <div class="container" style="padding-bottom:72px">
    <div class="card">
      <h2>Le mie recensioni (${reviews.length})</h2>
      ${reviews.length ? reviews.map((r) => `<article class="review">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <a href="/pro/${r.pro_id}" data-link><strong style="font-size:1.05rem">${esc(r.pro_name)}</strong></a>
          <span class="muted small">${fmtDate(r.created_at)}</span></div>
        ${stars(r.rating)}${r.title ? `<h4>${esc(r.title)}</h4>` : ''}<p>${esc(r.body)}</p></article>`).join('')
      : `<div class="empty" style="box-shadow:none"><div class="big">⭐</div><h3>Nessuna recensione ancora</h3>
          <p class="muted">Cerca un professionista con cui hai lavorato e lascia il tuo voto.</p>
          <a class="btn btn-primary" href="/cerca" data-link>Cerca professionisti</a></div>`}
    </div>
  </div>`;
}

async function proDashboard() {
  document.title = 'Il mio profilo — ProAdvisor';
  const p = await api('/api/pros/' + state.user.id);
  let skills = [...p.skills];

  const checks = [
    ['Foto profilo', !!p.avatar],
    ['Titolo del profilo', !!p.headline],
    ['Descrizione (almeno 80 caratteri)', p.bio.length >= 80],
    ['Almeno 3 competenze', p.skills.length >= 3],
    ['Almeno 3 foto dei lavori', p.photos.length >= 3],
    ['Numero di telefono', !!p.phone],
    ['Tariffa oraria', !!p.hourly_rate],
  ];
  const pct = Math.round((checks.filter((c) => c[1]).length / checks.length) * 100);

  app.innerHTML = `
  <div class="container page-head" style="display:flex;justify-content:space-between;align-items:end;gap:16px;flex-wrap:wrap">
    <div><div class="eyebrow">Area professionista</div><h1>Il tuo profilo</h1>
      <p class="muted" style="margin:0">Più è completo, più clienti ti contatteranno.</p></div>
    <a class="btn btn-ghost" href="/pro/${p.id}" data-link>👁️ Vedi profilo pubblico</a>
  </div>
  <div class="container dash-layout">
    <div>
      <form class="card" id="profileForm">
        <h2>Informazioni</h2>
        <div class="avatar-edit">
          <span id="avatarPreview">${avatar(p.name, p.avatar, p.id)}</span>
          <div><label class="btn btn-ghost btn-sm" style="cursor:pointer">📷 Cambia foto profilo
            <input type="file" accept="image/*" id="avatarInput" hidden></label>
            <div class="muted small" style="margin-top:6px">JPG, PNG o WEBP, max 5MB.</div></div>
        </div>
        <div id="formError"></div>
        <div class="grid-2">
          <div class="field"><label for="name">Nome o ragione sociale</label><input class="input" id="name" name="name" value="${esc(p.name)}" required></div>
          <div class="field"><label for="category">Categoria</label><select class="input" id="category" name="category">${categoryOptions(p.category, 'Scegli…')}</select></div>
          <div class="field"><label for="city">Città</label><input class="input" id="city" name="city" value="${esc(p.city)}" required></div>
          <div class="field"><label for="phone">Telefono</label><input class="input" id="phone" name="phone" value="${esc(p.phone)}" placeholder="+39 …"></div>
          <div class="field"><label for="hourly_rate">Tariffa oraria indicativa (€)</label><input class="input" id="hourly_rate" name="hourly_rate" type="number" min="0" value="${p.hourly_rate ?? ''}"></div>
          <div class="field"><label for="years_experience">Anni di esperienza</label><input class="input" id="years_experience" name="years_experience" type="number" min="0" value="${p.years_experience ?? ''}"></div>
        </div>
        <div class="field"><label for="headline">Titolo del profilo</label><input class="input" id="headline" name="headline" maxlength="120" value="${esc(p.headline)}" placeholder="Es. Pronto intervento idraulico 24/7"></div>
        <div class="field"><label for="bio">Descrizione</label><textarea class="input" id="bio" name="bio" maxlength="3000" placeholder="Racconta chi sei, come lavori, in che zone intervieni…">${esc(p.bio)}</textarea></div>
        <div class="field"><label>Competenze</label>
          <div class="skills-editor" id="skillsEditor"></div>
          <span class="hint">Scrivi una competenza e premi Invio.</span>
          <div class="suggestions" id="suggestions"></div>
        </div>
        <button class="btn btn-primary" type="submit">Salva modifiche</button>
      </form>

      <div class="card">
        <h2>Foto dei lavori <span class="muted small">(${p.photos.length}/30)</span></h2>
        <p class="muted">Mostra i lavori che hai realizzato: è il modo migliore per convincere un cliente.</p>
        <label class="dropzone" id="dropzone">
          <div class="big">🖼️</div><strong>Trascina qui le foto o clicca per sceglierle</strong>
          <div class="muted small">Fino a 10 alla volta · JPG, PNG, WEBP · max 5MB ciascuna</div>
          <input type="file" accept="image/*" multiple id="photosInput" hidden>
        </label>
        <div class="manage-photos">${p.photos.map((ph) => `
          <figure><img src="${esc(ph.path)}" alt=""><button class="del" data-del="${ph.id}" title="Elimina" type="button">✕</button>
            <input data-caption="${ph.id}" value="${esc(ph.caption)}" placeholder="Didascalia…" maxlength="140"></figure>`).join('')}</div>
      </div>
    </div>

    <aside>
      <div class="card">
        <h2>Completamento profilo</h2>
        <div style="display:flex;justify-content:space-between"><strong>${pct}%</strong><span class="muted small">${pct === 100 ? 'Perfetto! 🎉' : 'Continua così'}</span></div>
        <div class="progress"><i style="width:${pct}%"></i></div>
        <ul class="checklist">${checks.map(([l, d]) => `<li class="${d ? 'done' : ''}">${d ? '✅' : '⬜'} ${l}</li>`).join('')}</ul>
      </div>
      <div class="card">
        <h2>Le tue recensioni</h2>
        <div class="rating-summary" style="grid-template-columns:1fr;border:0;padding:0;margin:0">
          <div class="score"><strong>${p.review_count ? p.avg_rating.toFixed(1) : '–'}</strong>${stars(p.avg_rating, 20)}
            <div class="muted small">${plural(p.review_count, 'recensione', 'recensioni')}</div></div>
        </div>
        ${p.reviews.slice(0, 3).map((r) => `<article class="review"><strong>${esc(r.author)}</strong> ${stars(r.rating, 13)}<p class="small">${esc(r.body.slice(0, 140))}${r.body.length > 140 ? '…' : ''}</p></article>`).join('')}
        ${p.reviews.length ? `<a class="btn btn-ghost btn-sm" style="margin-top:12px" href="/pro/${p.id}#recensioni" data-link>Vedi tutte</a>` : '<p class="muted small" style="margin-top:12px">Condividi il tuo profilo con i clienti per ricevere le prime recensioni.</p>'}
      </div>
    </aside>
  </div>`;

  /* competenze */
  const renderSkills = () => {
    $('#skillsEditor').innerHTML =
      skills.map((s, i) => `<span class="chip">${esc(s)}<button type="button" data-rm="${i}" aria-label="Rimuovi">×</button></span>`).join('') +
      `<input id="skillInput" placeholder="${skills.length ? 'Aggiungi…' : 'Es. Riparazione caldaie'}" maxlength="40">`;
    const sugg = (SKILL_SUGGESTIONS[$('#category').value] || []).filter((s) => !skills.includes(s));
    $('#suggestions').innerHTML = sugg.map((s) => `<button type="button" data-add="${esc(s)}">+ ${esc(s)}</button>`).join('');
    const input = $('#skillInput');
    input.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) {
        e.preventDefault();
        addSkill(input.value);
        $('#skillInput').focus();
      } else if (e.key === 'Backspace' && !input.value && skills.length) {
        skills.pop();
        renderSkills();
        $('#skillInput').focus();
      } else if (e.key === 'Enter') e.preventDefault();
    });
  };
  const addSkill = (s) => {
    s = s.trim().replace(/,$/, '');
    if (s && !skills.includes(s) && skills.length < 20) skills.push(s);
    renderSkills();
  };
  $('#skillsEditor').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { skills.splice(+rm.dataset.rm, 1); renderSkills(); }
    else $('#skillInput').focus();
  });
  $('#suggestions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (b) addSkill(b.dataset.add);
  });
  $('#category').addEventListener('change', renderSkills);
  renderSkills();

  /* salvataggio */
  $('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const pending = $('#skillInput').value.trim();
    if (pending) addSkill(pending);
    const body = Object.fromEntries(['name', 'category', 'city', 'phone', 'hourly_rate', 'years_experience', 'headline', 'bio'].map((k) => [k, f[k].value]));
    body.skills = skills;
    try {
      await api('/api/me/profile', { method: 'PUT', body });
      state.user.name = body.name;
      await loadCategories();
      toast('Profilo salvato ✔');
      proDashboard();
      renderNav();
    } catch (err) {
      $('#formError').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
      f.scrollIntoView({ behavior: 'smooth' });
    }
  });

  /* avatar */
  $('#avatarInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      await api('/api/me/avatar', { method: 'POST', body: fd });
      toast('Foto profilo aggiornata');
      proDashboard();
    } catch (err) { toast(err.message, 'error'); }
  });

  /* foto lavori */
  const uploadPhotos = async (files) => {
    files = [...files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const fd = new FormData();
    files.slice(0, 10).forEach((f) => fd.append('photos', f));
    toast('Caricamento in corso…');
    try {
      const r = await api('/api/me/photos', { method: 'POST', body: fd });
      toast(r.skipped ? `Caricate. ${r.skipped} foto ignorate (limite 30).` : 'Foto caricate ✔');
      proDashboard();
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#photosInput').addEventListener('change', (e) => uploadPhotos(e.target.files));
  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => uploadPhotos(e.dataTransfer.files));

  $$('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Eliminare questa foto?'))) return;
    await api('/api/me/photos/' + b.dataset.del, { method: 'DELETE' });
    toast('Foto eliminata');
    proDashboard();
  }));
  $$('[data-caption]').forEach((inp) => inp.addEventListener('change', async () => {
    await api('/api/me/photos/' + inp.dataset.caption, { method: 'PATCH', body: { caption: inp.value } });
    toast('Didascalia salvata');
  }));
}

/* ---------- messaggi ---------- */

const pageTimers = [];
function clearPageTimers() {
  while (pageTimers.length) clearInterval(pageTimers.pop());
}

async function refreshUnread() {
  if (!state.user) return;
  try {
    const { unread } = await api('/api/messages/unread');
    setUnread(unread);
  } catch { /* offline o sessione scaduta: riproveremo */ }
}
function setUnread(n) {
  state.unread = n;
  const b = $('#unreadBadge');
  if (!b) return;
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : n;
}

const timeOf = (s) => new Date(s.replace(' ', 'T') + 'Z');
function fmtTime(s) {
  return timeOf(s).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}
function fmtDay(s) {
  const d = timeOf(s);
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Oggi';
  if (d.toDateString() === yesterday.toDateString()) return 'Ieri';
  return d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}
function fmtListDate(s) {
  const d = timeOf(s);
  if (d.toDateString() === new Date().toDateString()) return fmtTime(s);
  const days = (Date.now() - d) / 864e5;
  return d.toLocaleDateString('it-IT', days < 6 ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
}

const QUICK_MESSAGES = [
  'Buongiorno, vorrei un preventivo per un lavoro.',
  'Salve, è disponibile questa settimana?',
  'Ciao, può fare un sopralluogo?',
];

async function startConversation(p) {
  if (!state.user) {
    toast('Accedi per scrivere al professionista.');
    return navigate(`/accedi?next=/pro/${p.id}`);
  }
  const { conversation_id } = await api(`/api/pros/${p.id}/conversation`);
  if (conversation_id) return navigate(`/messaggi/${conversation_id}`);

  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  modal.innerHTML = `
    <form class="modal fade-in" role="dialog" aria-modal="true" aria-labelledby="mtitle">
      <div class="modal-head">${avatar(p.name, p.avatar, p.id)}
        <div><h2 id="mtitle">Scrivi a ${esc(p.name)}</h2><div class="muted small">${esc(p.category_name)} · ${esc(p.city)}</div></div>
        <button type="button" class="modal-x" aria-label="Chiudi">✕</button></div>
      <div id="modalError"></div>
      <div class="suggestions" style="margin:0 0 10px">${QUICK_MESSAGES.map((m) => `<button type="button" data-quick="${esc(m)}">${esc(m)}</button>`).join('')}</div>
      <textarea class="input" name="body" maxlength="2000" placeholder="Descrivi il lavoro: cosa serve, dove, quando…" required></textarea>
      <p class="muted small" style="margin:8px 0 16px">🔒 Il messaggio è visibile solo a te e al professionista.</p>
      <div style="display:flex;justify-content:flex-end;gap:10px">
        <button type="button" class="btn btn-ghost" data-close>Annulla</button>
        <button type="submit" class="btn btn-primary">Invia messaggio</button></div>
    </form>`;
  document.body.appendChild(modal);
  const form = modal.querySelector('form');
  const ta = form.body;
  ta.focus();
  const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || e.target.closest('.modal-x, [data-close]')) close();
    const q = e.target.closest('[data-quick]');
    if (q) { ta.value = q.dataset.quick + (ta.value ? '\n' + ta.value : ' '); ta.focus(); }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const r = await api(`/api/pros/${p.id}/messages`, { method: 'POST', body: { body: ta.value } });
      close();
      toast('Messaggio inviato ✔');
      navigate(`/messaggi/${r.conversation_id}`);
    } catch (err) {
      modal.querySelector('#modalError').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
      btn.disabled = false;
    }
  });
}

function conversationItem(c, activeId) {
  const mine = c.last_sender === state.user.id;
  return `<a class="conv ${c.id === activeId ? 'active' : ''} ${c.unread ? 'unread' : ''}" href="/messaggi/${c.id}" data-link>
    ${avatar(c.other_name, c.other_avatar, c.other_id)}
    <div class="conv-main">
      <div class="conv-top"><strong>${esc(c.other_name)}</strong><span class="muted small">${c.last_at ? fmtListDate(c.last_at) : ''}</span></div>
      <div class="conv-bottom"><span class="conv-last">${mine ? 'Tu: ' : ''}${esc(c.last_body || '')}</span>
        ${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</div>
    </div></a>`;
}

function bubbleHtml(m, prev) {
  const mine = m.sender_id === state.user.id;
  const newDay = !prev || timeOf(prev.created_at).toDateString() !== timeOf(m.created_at).toDateString();
  const grouped = !newDay && prev.sender_id === m.sender_id && timeOf(m.created_at) - timeOf(prev.created_at) < 5 * 60e3;
  return `${newDay ? `<div class="day-sep"><span>${fmtDay(m.created_at)}</span></div>` : ''}
    <div class="bubble-row ${mine ? 'mine' : 'theirs'} ${grouped ? 'grouped' : ''}" data-mid="${m.id}">
      <div class="bubble">${esc(m.body)}<span class="btime">${fmtTime(m.created_at)}</span></div></div>`;
}

async function messagesPage(_params, id) {
  if (!state.user) return navigate('/accedi?next=' + encodeURIComponent(here().pathname), { replace: true });
  document.title = 'Messaggi — ProAdvisor';
  document.body.classList.add('chat-mode');
  const activeId = id ? Number(id) : null;

  let conversations = await api('/api/conversations');
  const conv = conversations.find((c) => c.id === activeId);
  if (activeId && !conv) throw new Error('Conversazione non trovata.');

  const emptyList = `<div class="conv-empty"><div class="big">💬</div><strong>Nessun messaggio</strong>
    <p class="muted small">${state.user.role === 'pro' ? 'Qui arriveranno le richieste dei clienti.' : 'Trova un professionista e scrivigli dal suo profilo.'}</p>
    ${state.user.role === 'pro' ? '' : '<a class="btn btn-primary btn-sm" href="/cerca" data-link>Cerca professionisti</a>'}</div>`;

  app.innerHTML = `
  <div class="container chat ${activeId ? 'has-active' : ''}">
    <aside class="chat-list">
      <div class="chat-list-head"><h1>Messaggi</h1></div>
      <div id="convList">${conversations.length ? conversations.map((c) => conversationItem(c, activeId)).join('') : emptyList}</div>
    </aside>
    <section class="chat-thread">
      ${conv ? `
        <header class="thread-head">
          <a class="back" href="/messaggi" data-link aria-label="Torna ai messaggi">←</a>
          ${avatar(conv.other_name, conv.other_avatar, conv.other_id)}
          <div><strong>${esc(conv.other_name)}</strong>
            <div class="muted small">${conv.i_am === 'client' ? `${esc(conv.other_category_name || '')}` : 'Cliente'}</div></div>
          ${conv.i_am === 'client' ? `<a class="btn btn-ghost btn-sm" style="margin-left:auto" href="/pro/${conv.pro_id}" data-link>Vedi profilo</a>` : ''}
        </header>
        <div class="thread-body" id="threadBody"><div class="thread-loading muted small">Caricamento…</div></div>
        <form class="composer" id="composer">
          <textarea name="body" rows="1" maxlength="2000" placeholder="Scrivi un messaggio…" aria-label="Messaggio"></textarea>
          <button class="btn btn-primary send" type="submit" aria-label="Invia">➤</button>
        </form>`
      : `<div class="thread-empty"><div class="big">✉️</div><h2>Le tue conversazioni</h2>
          <p class="muted">${conversations.length ? 'Seleziona una conversazione a sinistra.' : 'Quando scriverai a un professionista, la conversazione apparirà qui.'}</p></div>`}
    </section>
  </div>`;

  const refreshList = async () => {
    conversations = await api('/api/conversations');
    if (conversations.length) $('#convList').innerHTML = conversations.map((c) => conversationItem(c, activeId)).join('');
    setUnread(conversations.reduce((n, c) => n + c.unread, 0));
  };

  if (!conv) {
    pageTimers.push(setInterval(refreshList, 8000));
    return;
  }

  /* thread */
  const body = $('#threadBody');
  let messages = [];
  let lastReadId = 0;
  const nearBottom = () => body.scrollHeight - body.scrollTop - body.clientHeight < 120;
  const paintRead = () => {
    $$('.read-mark', body).forEach((el) => el.remove());
    const mine = messages.filter((m) => m.sender_id === state.user.id);
    const last = mine[mine.length - 1];
    if (last && messages[messages.length - 1].id === last.id) {
      const row = body.querySelector(`[data-mid="${last.id}"]`);
      row?.insertAdjacentHTML('beforeend', `<div class="read-mark">${last.id <= lastReadId ? 'Letto ✓✓' : 'Inviato ✓'}</div>`);
    }
  };
  const append = (newMsgs, forceScroll) => {
    if (!newMsgs.length) return;
    const stick = forceScroll || nearBottom();
    if (!messages.length) body.innerHTML = '';
    newMsgs.forEach((m) => {
      if (messages.some((x) => x.id === m.id)) return;
      body.insertAdjacentHTML('beforeend', bubbleHtml(m, messages[messages.length - 1]));
      messages.push(m);
    });
    paintRead();
    if (stick) body.scrollTop = body.scrollHeight;
  };
  const load = async () => {
    const after = messages.length ? messages[messages.length - 1].id : 0;
    const r = await api(`/api/conversations/${conv.id}/messages?after=${after}`);
    const readChanged = r.last_read_id !== lastReadId;
    lastReadId = r.last_read_id;
    append(r.messages);
    if (readChanged && !r.messages.length) paintRead();
    if (r.messages.some((m) => m.sender_id !== state.user.id)) refreshList();
  };

  const form = $('#composer');
  const ta = form.body;
  let firstLoad; // chi invia prima che la cronologia sia caricata aspetta: così l'ordine resta giusto
  const autosize = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  ta.addEventListener('input', autosize);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  if (matchMedia('(min-width: 821px)').matches) ta.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    const btn = form.querySelector('.send');
    btn.disabled = true;
    try {
      await firstLoad;
      const m = await api(`/api/conversations/${conv.id}/messages`, { method: 'POST', body: { body: text } });
      ta.value = '';
      autosize();
      append([m], true);
      refreshList();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      ta.focus();
    }
  });

  firstLoad = load();
  await firstLoad;
  if (!messages.length) body.innerHTML = '<div class="thread-loading muted small">Nessun messaggio. Scrivi tu per primo!</div>';
  body.scrollTop = body.scrollHeight;
  refreshList();
  pageTimers.push(setInterval(() => load().catch(() => {}), 4000));
  pageTimers.push(setInterval(() => refreshList().catch(() => {}), 15000));
}

/* ---------- avvio ---------- */

async function loadCategories() {
  state.categories = await api('/api/categories');
}

(async function init() {
  $('#year').textContent = new Date().getFullYear();
  const [me] = await Promise.all([api('/api/auth/me'), loadCategories()]);
  state.user = me.user;
  render();
  refreshUnread();
  setInterval(refreshUnread, 15000);
})();

// La demo nel browser può cambiare utente o azzerare i dati da fuori (barra "Versione di prova").
window.addEventListener('proadvisor:session', async (e) => {
  state.user = (await api('/api/auth/me')).user;
  setUnread(0);
  await loadCategories();
  refreshUnread();
  if (e.detail?.message) toast(e.detail.message);
  else if (state.user) toast(`Ora sei ${state.user.name} (${state.user.role === 'pro' ? 'professionista' : 'cliente'})`);
  navigate(e.detail?.to || '/');
  window.scrollTo({ top: 0 });
});
