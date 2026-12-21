import { daysUntil, parseDay, isoDay } from './dates.js';

export const CAT = {
  classica: 'Classica', festival: 'Festival', live: 'Musica dal vivo', festa: 'Festa',
  sagra: 'Sagra', teatro: 'Teatro', film: 'Cinema',
};
export const ZONE = { bolzano: 'Bolzano', merano: 'Merano', dintorni: 'Dintorni' };

export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Come nel Radar Concerti: gli eventi a pagamento di queste categorie vanno prenotati,
// salvo quelli segnalati come gratuiti. L'admin può aggiungerne altri con booking_required.
const PAID_CATS = new Set(['classica', 'festival', 'live', 'teatro']);
export const isAutoBooking = (ev) =>
  PAID_CATS.has(ev.cat) && !/gratuit|ingresso libero/i.test(`${ev.description || ''} ${ev.full_description || ''}`);
export const needsBooking = (ev) => !!ev.booking_required || isAutoBooking(ev);

/**
 * Avviso di prenotazione per un evento, in base alle impostazioni admin.
 * level: "fortnight" (≤ 15 giorni) | "month" (≤ 30 giorni)
 */
export function bookingNotice(ev, alerts) {
  if (!needsBooking(ev)) return null;
  const d = daysUntil(ev.date);
  if (d < 0) return null;
  if (d <= 15 && alerts.fortnight) return { level: 'fortnight', days: d, text: 'Ultimi 15 giorni per prenotare' };
  if (d <= 30 && alerts.month && (d > 15 || !alerts.fortnight)) return { level: 'month', days: d, text: 'Ultimo mese per prenotare' };
  return null;
}

/**
 * Promemoria da mostrare nell'agenda: per ogni evento da prenotare, una voce
 * 30 giorni prima ("Ultimo mese") e una 15 giorni prima ("Ultimi 15 giorni"),
 * se l'admin ha attivato quell'avviso. Solo quelli con data tra from e to (ISO).
 */
export function bookingReminders(events, alerts, from, to) {
  const out = [];
  events.filter(needsBooking).forEach((ev) => {
    [[30, 'month', 'Ultimo mese per prenotare'], [15, 'fortnight', 'Ultimi 15 giorni per prenotare']].forEach(([days, level, text]) => {
      if (!alerts[level]) return;
      const d = parseDay(ev.date);
      d.setDate(d.getDate() - days);
      const date = isoDay(d);
      if (date >= from && date <= to) out.push({ reminder: true, id: `${ev.id}-pren${days}`, date, level, text, event: ev });
    });
  });
  return out.sort((a, b) => a.event.date.localeCompare(b.event.date) || (a.event.time || '').localeCompare(b.event.time || ''));
}

export const placeOf = (ev) => [ev.venue, ev.comune && ev.comune !== ev.venue ? ev.comune : null].filter(Boolean).join(', ');

export function groupByDay(list) {
  const byDay = {};
  list.forEach((e) => (byDay[e.date] ||= []).push(e));
  return Object.keys(byDay).sort().map((day) => [day, byDay[day]]);
}

/* Gruppi di generi per il calendario: ogni giorno mostra le icone dei gruppi presenti */
export const GROUP = { classica: 'musica', live: 'musica', festival: 'musica', teatro: 'teatro', film: 'cinema', festa: 'festa', sagra: 'festa' };
export const GROUPS = [
  { key: 'musica', label: 'Musica' },
  { key: 'teatro', label: 'Teatro' },
  { key: 'cinema', label: 'Cinema' },
  { key: 'festa', label: 'Feste e sagre' },
];
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  musica: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  teatro: svg('<path d="M4 4h16v6a8 8 0 0 1-16 0z"/><path d="M8.5 9h.01M15.5 9h.01"/><path d="M8.5 14a4.5 4.5 0 0 0 7 0"/>'),
  cinema: svg('<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 8l2.5-5 15.5 2.5-1 2.5"/><path d="M9 4l-1.5 4M15 4.8l-1.6 3.2"/>'),
  festa: svg('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="2.5"/>'),
};
