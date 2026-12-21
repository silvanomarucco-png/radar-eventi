# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Amici di Silvano, che ricevono il link al sito (spesso tramite il testo WhatsApp preparato in /admin) e lo aprono per scoprire cosa succede a Bolzano, Merano e dintorni. Il gestore è un solo admin (Silvano) che usa /admin.

## Product Purpose
Un'agenda e un calendario semplici e d'impatto per trovare gli eventi del giorno, della settimana e del mese. Successo: un amico apre il sito e in pochi secondi trova cosa fare e cosa prenotare in tempo.

## Positioning
Una selezione per una cerchia di amici, non un portale pubblico: eventi raccolti da teatri, cinema, associazioni e comuni, con avvisi "Da prenotare" 30 e 15 giorni prima, mi piace degli amici e classifica dei più votati.

## Operating Context
- Il link arriva su WhatsApp; il sito può essere protetto da password o magic link (`?accesso=CODICE`).
- Gli eventi li carica un altro sistema (Radar Concerti, task settimanale) nel DB Supabase; il sito li legge dalla vista `events_site`.
- L'admin sceglie quante settimane mostrare (1–8), accende gli avvisi di prenotazione e prepara il testo WhatsApp.

## Capabilities and Constraints
- Pagine: `/` agenda, `/classifica`, `/admin`, `/contatti`, `/privacy`, `/cookie`.
- Zone: Bolzano, Merano e dintorni, più Trento città.
- Mi piace: un voto per evento per browser, senza login.
- Il testo WhatsApp esiste solo in /admin, mai sul sito pubblico.
- Orari e prenotazioni possono cambiare: il sito rimanda sempre alla pagina ufficiale dell'evento.
- GDPR: banner consenso con blocco preventivo, font self-hosted, CSP in `netlify.toml`.
- Vista calendario per giorno/settimana/mese: obiettivo dichiarato, oggi il sito mostra blocchi di settimane.

## Brand Commitments
- Nome: "Radar Eventi", sottotitolo "Bolzano, Merano e dintorni".
- Lingua: solo italiano.
- Vincolo dell'utente: gli eventi da prenotare in anticipo hanno un colore diverso e un'interlinea stretta, per non occupare troppo spazio.

## Evidence on Hand
Eventi reali dal DB Supabase (alcune centinaia di eventi futuri). Nessuna testimonianza, recensione o dato d'uso da citare: non inventarli.

## Product Principles
1. Trovare subito: oggi, questa settimana, questo mese.
2. Compatto: molta informazione in poco spazio, soprattutto per gli eventi da prenotare.
3. Prenotare in tempo è il valore principale: gli avvisi devono saltare all'occhio.
4. Fatto per amici: semplice, senza account, condivisibile su WhatsApp.
