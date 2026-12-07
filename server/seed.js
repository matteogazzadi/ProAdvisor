// Popola il database con dati dimostrativi. Uso: npm run seed
const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR } = require('./db');
const { hashPassword } = require('./index');
const CATEGORIES = require('./categories');

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

db.exec('DELETE FROM messages; DELETE FROM conversations; DELETE FROM reviews; DELETE FROM photos; DELETE FROM pros; DELETE FROM sessions; DELETE FROM users; DELETE FROM sqlite_sequence;');

const PASSWORD = hashPassword('password');

const palettes = [
  ['#0f766e', '#14b8a6'], ['#1d4ed8', '#60a5fa'], ['#b45309', '#f59e0b'], ['#be123c', '#fb7185'],
  ['#6d28d9', '#a78bfa'], ['#15803d', '#4ade80'], ['#0e7490', '#22d3ee'], ['#9a3412', '#fb923c'],
];

function makePhoto(name, label, icon, i) {
  const [a, b] = palettes[i % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
  <pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M0 40L40 0" stroke="#fff" stroke-opacity=".08" stroke-width="2"/></pattern></defs>
  <rect width="800" height="600" fill="url(#g)"/><rect width="800" height="600" fill="url(#p)"/>
  <circle cx="${600 - (i % 3) * 120}" cy="${140 + (i % 4) * 30}" r="${160 + (i % 5) * 20}" fill="#fff" fill-opacity=".08"/>
  <text x="400" y="300" font-size="150" text-anchor="middle" dominant-baseline="middle">${icon}</text>
  <text x="400" y="480" font-family="Helvetica,Arial,sans-serif" font-size="34" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>
</svg>`;
  const file = `seed-${name}.svg`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), svg);
  return '/uploads/' + file;
}

const pros = [
  { name: 'Marco Rossi', cat: 'idraulico', city: 'Milano', headline: 'Pronto intervento idraulico 24/7', rate: 45, years: 15,
    skills: ['Perdite e infiltrazioni', 'Caldaie', 'Scarichi otturati', 'Bagni completi', 'Pronto intervento'],
    bio: 'Idraulico con 15 anni di esperienza a Milano e hinterland. Intervengo in giornata per perdite, scarichi otturati e guasti alla caldaia. Preventivi gratuiti e trasparenti, lavoro pulito e garantito.',
    works: ['Rifacimento bagno', 'Sostituzione caldaia', 'Impianto cucina'] },
  { name: 'Giulia Bianchi', cat: 'elettricista', city: 'Roma', headline: 'Impianti elettrici e domotica certificati', rate: 40, years: 9,
    skills: ['Impianti civili', 'Domotica', 'Certificazioni', 'Quadri elettrici', 'Illuminazione LED'],
    bio: 'Elettricista abilitata, mi occupo di impianti nuovi e rifacimenti con rilascio di dichiarazione di conformità. Specializzata in domotica e risparmio energetico.',
    works: ['Quadro elettrico', 'Illuminazione LED', 'Domotica smart home'] },
  { name: 'Traslochi Fratelli Conti', cat: 'facchino', city: 'Torino', headline: 'Traslochi, sgomberi e montaggio mobili', rate: 30, years: 20,
    skills: ['Traslochi', 'Sgomberi', 'Montaggio mobili', 'Furgone con autista', 'Imballaggio'],
    bio: 'Squadra di facchini esperti per traslochi in città e fuori regione. Portiamo noi gli imballi, smontiamo e rimontiamo i mobili. Puntuali e attenti ai tuoi oggetti.',
    works: ['Trasloco appartamento', 'Montaggio cucina', 'Sgombero cantina'] },
  { name: 'Luca Ferrari', cat: 'imbianchino', city: 'Bologna', headline: 'Tinteggiature, stucchi e decorazioni', rate: 28, years: 12,
    skills: ['Tinteggiatura interni', 'Stucco veneziano', 'Cartongesso', 'Trattamento muffa', 'Facciate'],
    bio: 'Dipingo case come se fossero la mia. Tinteggiature, effetti decorativi, trattamenti antimuffa e piccoli lavori in cartongesso. Proteggo pavimenti e mobili prima di iniziare.',
    works: ['Soggiorno tortora', 'Stucco veneziano', 'Parete in cartongesso'] },
  { name: 'Andrea Esposito', cat: 'idraulico', city: 'Napoli', headline: 'Idraulico e termoidraulico', rate: 35, years: 7,
    skills: ['Caldaie', 'Climatizzatori', 'Perdite', 'Rubinetteria'],
    bio: 'Termoidraulico a Napoli, installazione e manutenzione caldaie e condizionatori. Disponibile anche il sabato.',
    works: ['Installazione caldaia', 'Box doccia'] },
  { name: 'Sara Romano', cat: 'pulizie', city: 'Milano', headline: 'Pulizie case, uffici e post-cantiere', rate: 22, years: 6,
    skills: ['Pulizie domestiche', 'Uffici', 'Post-cantiere', 'Vetri', 'Sanificazione'],
    bio: 'Piccola impresa di pulizie con personale formato e prodotti ecologici. Interventi singoli o abbonamenti settimanali.',
    works: ['Pulizia post-cantiere', 'Ufficio open space'] },
  { name: 'Davide Colombo', cat: 'elettricista', city: 'Milano', headline: 'Elettricista per casa e negozi', rate: 38, years: 11,
    skills: ['Impianti civili', 'Videocitofoni', 'Antifurto', 'Wallbox auto elettrica'],
    bio: 'Installo prese, punti luce, videocitofoni, antifurti e wallbox per la ricarica dell’auto elettrica. Lavoro preciso e ordinato.',
    works: ['Wallbox garage', 'Impianto negozio'] },
  { name: 'Paolo Ricci', cat: 'falegname', city: 'Firenze', headline: 'Mobili su misura e restauro', rate: 42, years: 25,
    skills: ['Mobili su misura', 'Restauro', 'Porte e finestre', 'Cucine', 'Parquet'],
    bio: 'Bottega artigiana fiorentina dal 1999. Realizzo mobili su misura, restauro pezzi antichi e installo porte e infissi in legno.',
    works: ['Libreria su misura', 'Restauro cassettone', 'Cucina in rovere'] },
  { name: 'Verde Vivo di Elena Greco', cat: 'giardiniere', city: 'Verona', headline: 'Cura del verde e progettazione giardini', rate: 25, years: 10,
    skills: ['Potature', 'Prati', 'Irrigazione', 'Progettazione', 'Siepi'],
    bio: 'Progetto e curo giardini privati e condominiali. Impianti di irrigazione automatica, potature e manutenzione stagionale.',
    works: ['Giardino mediterraneo', 'Irrigazione automatica'] },
  { name: 'Roberto Marino', cat: 'fabbro', city: 'Roma', headline: 'Apertura porte e serrature h24', rate: 50, years: 18,
    skills: ['Apertura porte', 'Serrature di sicurezza', 'Cancelli', 'Inferriate'],
    bio: 'Fabbro a Roma, pronto intervento 24 ore su 24 per aperture porte senza danni. Sostituzione cilindri europei e cancelli su misura.',
    works: ['Cancello in ferro', 'Cilindro di sicurezza'] },
  { name: 'Francesca Bruno', cat: 'climatizzazione', city: 'Bari', headline: 'Climatizzatori e pompe di calore', rate: 40, years: 8,
    skills: ['Installazione condizionatori', 'Manutenzione', 'Pompe di calore', 'Ricarica gas'],
    bio: 'Tecnica frigorista certificata F-GAS. Installo e faccio manutenzione di climatizzatori di tutte le marche.',
    works: ['Dual split', 'Pompa di calore'] },
  { name: 'Matteo Gallo', cat: 'muratore', city: 'Torino', headline: 'Ristrutturazioni chiavi in mano', rate: 35, years: 22,
    skills: ['Ristrutturazioni', 'Demolizioni', 'Massetti', 'Intonaci', 'Bagni'],
    bio: 'Ristrutturo appartamenti chiavi in mano coordinando idraulici ed elettricisti di fiducia. Un unico referente, tempi certi.',
    works: ['Ristrutturazione appartamento', 'Bagno moderno', 'Massetto'] },
  { name: 'Simone Costa', cat: 'tecnico-pc', city: 'Bologna', headline: 'Assistenza informatica a domicilio', rate: 30, years: 5,
    skills: ['Riparazione PC', 'Reti Wi-Fi', 'Recupero dati', 'Stampanti'],
    bio: 'Risolvo problemi di computer, reti Wi-Fi e stampanti direttamente a casa tua o in ufficio. Spiego tutto in modo semplice.',
    works: ['Rete Wi-Fi mesh'] },
  { name: 'Alessio Fontana', cat: 'facchino', city: 'Milano', headline: 'Facchinaggio e piccoli traslochi', rate: 25, years: 4,
    skills: ['Piccoli traslochi', 'Montaggio mobili IKEA', 'Trasporto elettrodomestici'],
    bio: 'Giovane e affidabile, con furgone proprio. Ideale per piccoli traslochi, studenti e montaggio mobili.',
    works: ['Montaggio armadio'] },
  { name: 'Chiara Lombardi', cat: 'piastrellista', city: 'Padova', headline: 'Posa pavimenti e rivestimenti', rate: 36, years: 13,
    skills: ['Gres porcellanato', 'Grandi formati', 'Mosaico', 'Resina'],
    bio: 'Posa a regola d’arte di pavimenti e rivestimenti, anche grandi formati e mosaici. Fughe perfette garantite.',
    works: ['Gres effetto legno', 'Mosaico bagno'] },
];

const clients = ['Elisa M.', 'Giorgio P.', 'Martina L.', 'Federico S.', 'Anna T.', 'Stefano V.', 'Laura C.', 'Nicola D.'];

const reviewPool = {
  5: [
    ['Bravissimo e puntuale', 'Arrivato all’ora concordata, lavoro impeccabile e prezzo onesto. Lo consiglio a tutti!'],
    ['Professionalità top', 'Ha spiegato tutto con chiarezza prima di iniziare e ha lasciato tutto pulito. Super consigliato.'],
    ['Risolto in un’ora', 'Altri mi avevano detto che serviva un lavoro enorme, invece ha trovato il problema subito. Grazie!'],
    ['Lo richiamerò sicuramente', 'Gentile, preciso e veloce. Il preventivo è stato rispettato al centesimo.'],
  ],
  4: [
    ['Ottimo lavoro', 'Lavoro fatto bene, solo un piccolo ritardo nell’arrivo, ma ha avvisato per tempo.'],
    ['Consigliato', 'Buon rapporto qualità prezzo, molto disponibile per le mie domande.'],
  ],
  3: [['Nella media', 'Il lavoro è stato fatto, ma ci è voluto più del previsto e il prezzo finale è salito un po’.']],
  2: [['Poteva andare meglio', 'Lavoro discreto ma comunicazione difficile, ho dovuto richiamarlo più volte.']],
};

const insUser = db.prepare('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)');
const insPro = db.prepare(
  'INSERT INTO pros (user_id, category, city, headline, bio, skills, phone, hourly_rate, years_experience, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
const insPhoto = db.prepare('INSERT INTO photos (pro_id, path, caption) VALUES (?, ?, ?)');
const insReview = db.prepare('INSERT INTO reviews (pro_id, user_id, rating, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)');

let seed = 42;
const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 19).replace('T', ' ');

const clientIds = clients.map((name, i) =>
  Number(insUser.run(name, `cliente${i + 1}@demo.it`, PASSWORD, 'client', daysAgo(400)).lastInsertRowid)
);

let photoN = 0;
pros.forEach((p, i) => {
  const email = i === 0 ? 'pro@demo.it' : `pro${i + 1}@demo.it`;
  const id = Number(insUser.run(p.name, email, PASSWORD, 'pro', daysAgo(30 + i * 17)).lastInsertRowid);
  insPro.run(id, p.cat, p.city, p.headline, p.bio, JSON.stringify(p.skills), `+39 3${30 + i} ${1234567 + i * 98765}`, p.rate, p.years, i % 3 === 0 ? 1 : 0);
  const icon = CATEGORIES.find((c) => c.id === p.cat).icon;
  p.works.forEach((w) => insPhoto.run(id, makePhoto(`${id}-${photoN}`, w, icon, photoN++), w));

  const nReviews = 2 + Math.floor(rand() * 6);
  const reviewers = [...clientIds].sort(() => rand() - 0.5).slice(0, nReviews);
  reviewers.forEach((uid) => {
    const r = rand();
    const stars = r < 0.55 ? 5 : r < 0.82 ? 4 : r < 0.93 ? 3 : 2;
    const pool = reviewPool[stars];
    const [title, body] = pool[Math.floor(rand() * pool.length)];
    insReview.run(id, uid, stars, title, body, daysAgo(Math.floor(rand() * 200)));
  });
});


// Conversazione dimostrativa tra cliente1@demo.it e pro@demo.it.
const minsAgo = (m) => new Date(Date.now() - m * 60e3).toISOString().slice(0, 19).replace('T', ' ');
const demoPro = db.prepare("SELECT id FROM users WHERE email = 'pro@demo.it'").get().id;
const demoClient = clientIds[0];
const convId = Number(
  db.prepare('INSERT INTO conversations (client_id, pro_id, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(demoClient, demoPro, minsAgo(1500), minsAgo(20)).lastInsertRowid
);
const insMsg = db.prepare('INSERT INTO messages (conversation_id, sender_id, body, created_at, read_at) VALUES (?, ?, ?, ?, ?)');
[
  [demoClient, 'Buongiorno Marco, ho una perdita sotto il lavandino della cucina. Riuscirebbe a passare questa settimana?', 1500, true],
  [demoPro, 'Buongiorno! Certo. Mi manda una foto della perdita? Così capisco se serve sostituire il sifone.', 1440, true],
  [demoClient, 'Ecco, gocciola dal raccordo sotto il rubinetto. Abito in zona Città Studi.', 1430, true],
  [demoPro, 'Perfetto, probabilmente basta cambiare la guarnizione. Posso venire giovedì alle 9:00, intervento sui 60€.', 1400, true],
  [demoClient, 'Giovedì alle 9 va benissimo, grazie! Le lascio il citofono: Bianchi, scala B.', 20, false],
].forEach(([sender, body, ago, read]) => insMsg.run(convId, sender, body, minsAgo(ago), read ? minsAgo(ago - 1) : null));

console.log(`Seed completato: ${pros.length} professionisti, ${clients.length} clienti.`);
console.log('Accessi demo (password: "password"): pro@demo.it (professionista), cliente1@demo.it (cliente)');
