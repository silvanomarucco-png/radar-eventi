import { isoDay, addDays, today } from './dates.js';
import { needsBooking } from './events.js';

/**
 * Eventi dei prossimi 14 giorni salvati in questo browser: alla visita successiva la home li mostra
 * subito, mentre carica i dati aggiornati dal database.
 */
const KEY = 'radarEventi.eventi';
const VERSION = 1;          // da aumentare se cambia la forma dei dati salvati
const DAYS = 14;
const REMINDER_DAYS = 30;   // un avviso di prenotazione compare fino a 30 giorni prima dell'evento

export function clearCache() {
  try { localStorage.removeItem(KEY); } catch { /* navigazione privata */ }
}

/** token: codice di accesso con cui sono stati letti gli eventi (null se il sito è pubblico) */
export function saveCache({ token, events, likes, alerts, lastScan }) {
  const to = isoDay(addDays(today(), DAYS - 1));
  // Oltre i 14 giorni servono solo gli eventi da prenotare, per gli avvisi che cadono in questo periodo
  const reminderTo = isoDay(addDays(today(), DAYS - 1 + REMINDER_DAYS));
  const kept = events.filter((e) => e.date <= to || (e.date <= reminderTo && needsBooking(e)));
  const keptLikes = Object.fromEntries(kept.filter((e) => likes[e.id]).map((e) => [e.id, likes[e.id]]));
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, token, to, events: kept, likes: keptLikes, alerts, lastScan }));
  } catch {
    clearCache();   // spazio esaurito o navigazione privata: meglio nessuna copia che una vecchia
  }
}

/** Copia salvata senza i giorni passati, oppure null se manca, è scaduta o è di un altro accesso */
export function readCache(token) {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    const from = isoDay(today());
    if (!c || c.v !== VERSION || c.token !== token || c.to < from) return null;
    const events = c.events.filter((e) => e.date >= from);
    return events.some((e) => e.date <= c.to) ? { ...c, events } : null;
  } catch {
    return null;
  }
}
