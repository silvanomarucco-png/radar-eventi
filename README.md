# Radar Eventi

Agenda settimanale degli eventi a Bolzano, Merano e dintorni. Legge lo stesso database Supabase
del Radar (`radar-concerti-alto-adige`), con un pannello admin e il testo pronto per WhatsApp.

- `/` sito pubblico
- `/classifica` gli eventi con più mi piace
- `/admin` gestione (settimane visibili, avvisi di prenotazione, eventi da prenotare, testo WhatsApp, accesso al sito)
- `/contatti` modulo contatti, `/privacy` e `/cookie` pagine legali

Il testo WhatsApp si prepara solo in `/admin`; il sito pubblico non lo mostra.

Stack: Vite + Tailwind CSS 4 + JavaScript senza framework + `@supabase/supabase-js`.

## Avvio locale

```bash
npm install
npm run dev        # http://localhost:5173  e  /admin.html
npm run build      # genera dist/
```

## Database (una volta sola)

1. Supabase › SQL Editor › esegui `supabase/setup.sql`. Aggiunge soltanto oggetti nuovi:
   colonna `events.booking_required`, tabelle `app_settings`, `admins`, `site_access` e `access_links`,
   funzioni `is_admin()` e `site_*`/`admin_*` per l'accesso, vista `events_site`. La vista `events_app` usata dall'app esistente non viene toccata.
2. Aggiungi la tua email agli admin:
   `insert into public.admins (email) values ('tua@email.it');`
3. Per i mi piace esegui anche `supabase/likes.sql` (tabella `event_likes` e funzioni
   `likes_for`, `toggle_like`, `top_events`).
4. Per il modulo contatti esegui `supabase/contatti.sql` (tabelle `contact_messages` e
   `newsletter_subscribers`, leggibili solo dagli admin, e funzione `submit_contact`).
5. Authentication › Users › Add user: crea l'utente con la stessa email e una password.

## Deploy su Netlify

1. Netlify › Add new site › Import from Git › scegli questo repository.
2. Le impostazioni arrivano da `netlify.toml` (build `npm run build`, publish `dist`).
3. Facoltativo: in Environment variables puoi impostare `VITE_SUPABASE_URL` e `VITE_SUPABASE_KEY`;
   altrimenti usa i valori in `src/lib/supabase.js` (la chiave publishable è pubblica, i dati
   sono protetti dalle policy RLS).
4. Supabase › Authentication › URL Configuration: aggiungi l'indirizzo Netlify come Site URL.
   In **Redirect URLs** aggiungi anche `https://TUO-SITO.netlify.app/admin.html`: serve al link
   "Password dimenticata?" della pagina admin.

## Come si usa

| Cosa | Dove |
| --- | --- |
| Scegliere quante settimane mostrare | `/admin` › Settimane visibili › scegli da 1 a 8 › Salva. Il sito mostra blocchi di 7 giorni a partire da oggi (predefinito: 1). |
| Accendere/spegnere gli avvisi | `/admin` › Avvisi prenotazione. "Ultimo mese" (30–16 giorni) e "Ultimi 15 giorni" si attivano separatamente e si salvano subito. |
| Avvisi di prenotazione | Automatici per classica, festival, musica dal vivo e teatro (salvo "gratuito"/"ingresso libero"), come nel Radar Concerti. Nell'agenda compare una voce "Prenota" 30 e 15 giorni prima. In `/admin` › Eventi da prenotare puoi segnalarne altri: quelli segnalati vanno anche in "Da prenotare adesso". |
| Password dimenticata | `/admin` › scrivi l'email › "Password dimenticata?". Il link dell'email apre la pagina per scegliere la nuova password. |
| Mi piace | Sul sito, il cuore accanto a ogni evento (e nella scheda). Un voto per evento per browser; si toglie toccandolo di nuovo. Classifica in `/classifica`. |
| Testo WhatsApp | Solo in `/admin` › Testo WhatsApp: scegli settimana, zona e il link al sito (normale o un magic link), poi Copia testo. |
| Proteggere il sito | `/admin` › Accesso al sito › imposta la password e spunta "Proteggi il sito". Finché non la spunti il sito resta pubblico. |
| Magic link | `/admin` › Accesso al sito › scrivi per chi è › Crea link (viene anche copiato). Il link `https://…/?accesso=CODICE` fa entrare senza password e vale finché non lo disattivi; il browser lo ricorda. Si può riattivare o, se disattivato, eliminare. |
| Cambiare la password | `/admin` › Accesso al sito › Nuova password. Chi era entrato con la vecchia deve inserire la nuova; i magic link restano validi. |

Formato del testo: `*grassetto*` e `_corsivo_` di WhatsApp, un blocco per giorno, link su riga
propria (WhatsApp li rende cliccabili), avviso di prenotazione se attivo, link al sito in fondo.

## Scelte UX

- **La settimana è il titolo.** La data in grande (Big Shoulders Display, rosso porfido) risponde
  subito alla domanda "cosa c'è questa settimana?" e cambia con una sola animazione.
- **Prenotare prima di scorrere.** "Da prenotare adesso" sta sopra l'agenda e mostra i giorni
  rimasti in grande: è l'azione che, se rimandata, si perde.
- **Orientarsi in un colpo d'occhio.** Striscia dei 7 giorni con il numero di eventi, filtri per zona e
  genere sempre in alto; orari allineati in colonna per scorrere la giornata.
- **Gerarchia tipografica.** Display condensato solo per date e titoli di sezione; Instrument Sans per
  il testo (17px, interlinea 1,55, righe sotto gli 80 caratteri).
- **Palette dal territorio.** Calcare `#F4F5F2`, abete `#15302A`, porfido `#8E2C38`,
  enrosadira `#F6C9BC` (il rosa delle Dolomiti al tramonto), nebbia `#5B6B65`.
- **Accessibilità.** Focus visibile, `prefers-reduced-motion`, link "Vai agli eventi", dialoghi nativi.

## Sito protetto: come funziona

- Il codice di accesso (dal magic link o restituito da `site_login` dopo la password giusta) resta in
  `localStorage` e va in ogni richiesta nell'header `x-site-token`.
- Il database lo controlla con `site_access_ok()`: senza codice valido la vista `events_site`
  è vuota e le funzioni dei mi piace (`likes_for`, `toggle_like`, `top_events`) non restituiscono nulla.
  Gli admin collegati entrano sempre.
- La password è salvata cifrata (bcrypt, `pgcrypto`); un tentativo sbagliato risponde dopo 1 secondo.
- Limite: la tabella `events` e la vista `events_app` restano leggibili con la chiave pubblica perché
  le usa l'app del Radar Concerti. La protezione copre il sito, non quei dati grezzi.

## Copia locale degli eventi

La home salva in `localStorage` (`radarEventi.eventi`, vedi `src/lib/cache.js`) gli eventi dei prossimi 14 giorni.
Alla visita successiva li mostra subito e intanto carica tutto dal database, che poi sostituisce la copia.
La copia vale solo con lo stesso codice di accesso e si cancella se il database nega l'accesso.

## Privacy e GDPR (privacy by design)

```
partials/footer-legale.html   footer con dati societari, link alle policy e "Preferenze cookie" (incluso in ogni pagina in fase di build)
src/consent.js                banner cookie e blocco preventivo, JavaScript puro
contatti.html + src/contatti.js  modulo contatti minimizzato
privacy.html, cookie.html     template delle policy con segnaposto [TRA PARENTESI QUADRE]
supabase/contatti.sql         tabelle e funzione del modulo contatti (conservazione 12 mesi)
netlify.toml                  Content-Security-Policy: risorse solo da questo dominio e da Supabase (UE)
```

- **Nessuna risorsa esterna.** Font installati con `@fontsource` e serviti da `dist/assets`; icone SVG inline;
  la CSP blocca qualunque CDN aggiunto per errore. Unica connessione esterna: Supabase, regione `eu-central-1` (Francoforte).
- **Blocco preventivo.** Uno script non tecnico si scrive `<script type="text/plain" data-consent="statistiche" data-src="…">`
  (oppure `<template data-consent="marketing">` per iframe): parte solo dopo il consenso. Da codice: `onConsent('statistiche', fn)`.
  Accetta / Rifiuta / Personalizza hanno la stessa classe `btn-consent`; la × rifiuta; la scelta scade dopo 6 mesi.
  Se aggiungi un servizio: categoria in `CATEGORIES`, dominio nella CSP, riga nella Cookie policy, nuova `POLICY_VERSION`.
- **Modulo contatti.** Solo email e messaggio; casella informativa obbligatoria e mai pre-spuntata; casella avvisi email
  facoltativa e separata. Si salvano versione dell'informativa e data come prova.
- **Mi piace.** Il codice casuale del browser nasce solo al primo "mi piace", non alla visita.
- **Prima di pubblicare** sostituisci tutti i `[SEGNAPOSTO]` in `partials/footer-legale.html`, `privacy.html` e `cookie.html`.
