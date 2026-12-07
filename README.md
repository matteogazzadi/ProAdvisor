# ProAdvisor

Il "TripAdvisor dei professionisti": idraulici, elettricisti, facchini e artigiani si registrano e creano il proprio profilo con foto dei lavori e competenze. I clienti li cercano per categoria e città e lasciano voti e recensioni.

## Avvio rapido

Requisiti: **Node.js 22.13 o superiore** (usa il database SQLite integrato in Node, nessuna installazione esterna).

```bash
npm install
npm run seed   # opzionale: carica 15 professionisti e recensioni di esempio
npm start      # http://localhost:3000
```

Account demo (password `password`):
- Cliente: `cliente1@demo.it`
- Professionista: `pro@demo.it`

## Funzionalità

- **Ricerca**: per parola chiave, categoria, città e voto minimo; ordinamento per voto, numero di recensioni, prezzo o data di iscrizione.
- **Profilo pubblico**: galleria foto con lightbox, competenze, tariffa, anni di esperienza, contatto telefonico, distribuzione dei voti e recensioni.
- **Recensioni**: ogni cliente può lasciare una recensione (1–5 stelle) per professionista, modificarla o eliminarla.
- **Area professionista**: modifica dati, foto profilo, competenze (con suggerimenti per categoria), caricamento foto dei lavori con drag & drop e didascalie, indicatore di completamento del profilo.
- **Messaggi**: chat privata tra cliente e professionista (pulsante "Scrivi" sul profilo), contatore dei non letti, conferma di lettura, aggiornamento automatico ogni pochi secondi, layout dedicato su mobile.
- **Account**: registrazione come cliente o professionista, password con hash scrypt, sessioni in cookie httpOnly.

## Struttura

```
server/
  index.js       API Express + file statici
  db.js          schema SQLite (node:sqlite)
  categories.js  elenco categorie
  seed.js        dati dimostrativi
public/
  index.html, styles.css, app.js   frontend single-page (JS vanilla, senza build)
data/            database e foto caricate (creata in automatico, esclusa da git)
```

Variabili d'ambiente: `PORT` (default 3000), `DATA_DIR` (cartella per database e upload), `NODE_ENV=production` (cookie `secure`, richiede HTTPS).
