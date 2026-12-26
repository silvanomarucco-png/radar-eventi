import { sb, accessToken, loadSettings, loadEvents, DEFAULT_ALERTS, DEFAULT_WEEKS } from './lib/supabase.js';
import {
  parseDay, isoDay, addDays, today, daysUntil, hhmm,
  weekdayShort, monthShort, dayLong, cap,
} from './lib/dates.js';
import { CAT, ZONE, GROUP, GROUPS, ICON, esc, bookingNotice, bookingReminders, placeOf, groupByDay } from './lib/events.js';
import { loadLikes, toggleLike, heartSvg } from './lib/likes.js';
import { requireAccess } from './lib/gate.js';
import { readCache, saveCache } from './lib/cache.js';

// Link "Password dimenticata?" arrivato sulla home (Site URL di Supabase): lo passo alla pagina admin
if (/type=recovery|error_description/.test(location.hash)) location.replace(`/admin.html${location.hash}`);

const $ = (id) => document.getElementById(id);

const state = {
  months: [],                // mesi visibili ("2026-12"), dal mese di oggi a quello dell'ultimo giorno in programma
  month: null,               // mese mostrato nel calendario
  lastDay: null,             // ultimo giorno in programma (ISO): fine del quarto mese dopo quello di oggi
  active: null,              // giorno visibile nella lista, evidenziato nel calendario compatto
  cachedTo: null,            // si vede la copia salvata: ultimo giorno che contiene (ISO). null = dati del database
  alerts: DEFAULT_ALERTS,
  all: [],                   // eventi caricati (da oggi all'ultimo giorno + 30, per gli avvisi di prenotazione)
  zone: '',
  gen: '',                   // gruppo di generi: musica, teatro, cinema, festa
  lastScan: null,
  likes: {},                 // id evento -> { likes, liked }
  likesOn: true,             // false se il database dei voti non risponde: i cuori spariscono
};

const MONTHS_AHEAD = 4;
const todayIso = () => isoDay(today());
const monthTitle = (d) => new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(d);

/* ---------- Caricamento ---------- */

const likedNow = new Set();   // "mi piace" toccati in questa visita: valgono più di quelli letti dal database

function setupMonths() {
  // Il calendario mostra il mese corrente e i 4 successivi
  const t0 = today();
  state.lastDay = isoDay(new Date(t0.getFullYear(), t0.getMonth() + MONTHS_AHEAD + 1, 0));
  for (let i = 0; i <= MONTHS_AHEAD; i++) {
    state.months.push(isoDay(new Date(t0.getFullYear(), t0.getMonth() + i, 1)).slice(0, 7));
  }
  state.month = state.months[0];
}

/** Mostra subito gli eventi salvati nella visita precedente, se ci sono */
function showCached() {
  const c = readCache(accessToken);
  if (!c) return;
  Object.assign(state, { all: c.events, likes: c.likes, alerts: c.alerts, lastScan: c.lastScan, cachedTo: c.to });
  renderFilters();
  renderBookingRail();
  render();
}

/** Accesso negato: via dalla pagina gli eventi già mostrati dalla copia salvata */
function hideCached() {
  if (!state.cachedTo) return;
  Object.assign(state, { all: [], likes: {} });
  renderBookingRail();
  render();
  if ($('eventDialog').open) $('eventDialog').close();
}

const saveEvents = () => saveCache({
  token: accessToken, events: state.all, likes: state.likes, alerts: state.alerts, lastScan: state.lastScan,
});

async function init() {
  try {
    const s = await loadSettings().catch(() => ({ weeksAhead: DEFAULT_WEEKS, alerts: DEFAULT_ALERTS }));
    const from = todayIso();
    // +30 giorni oltre l'ultimo giorno: servono gli eventi i cui avvisi di prenotazione cadono nel periodo
    const to = isoDay(addDays(parseDay(state.lastDay), 30));
    const all = await loadEvents(from, to).catch(async () => {
      // Se la vista del nuovo sito non è ancora stata creata, usa quella esistente
      const { data, error } = await sb.from('events_app').select('*').gte('date', from).lte('date', to).order('date').order('time', { nullsFirst: false });
      if (error) throw error;
      return data;
    });
    const likes = await loadLikes(all.map((e) => e.id)).catch(() => { state.likesOn = false; return {}; });
    likedNow.forEach((id) => { if (state.likes[id]) likes[id] = state.likes[id]; });

    const wasCached = !!state.cachedTo;
    Object.assign(state, { all, likes, alerts: s.alerts, lastScan: all[0]?.last_scan || null, cachedTo: null });
    if (wasCached) keepPlace(() => { renderBookingRail(); render(); });
    else { renderFilters(); renderBookingRail(); render(); }
    saveEvents();
  } catch (err) {
    $('summary').textContent = state.cachedTo
      ? `Non riesco ad aggiornare gli eventi: vedi quelli salvati, fino a ${dayLong(parseDay(state.cachedTo))}. Controlla la connessione e ricarica la pagina.`
      : 'Non riesco a caricare gli eventi. Controlla la connessione e ricarica la pagina.';
    console.error(err);
  }
}

/** Ridisegna la pagina lasciando fermo il giorno che si sta leggendo e il focus della tastiera */
function keepPlace(draw) {
  const line = (size?.small || 0) + 40;
  const day = scrollY > 0 && [...document.querySelectorAll('#giorni section[data-day]')]
    .find((el) => el.getBoundingClientRect().bottom > line)?.id;
  const top = day && $(day).getBoundingClientRect().top;
  const { id, day: calDay, like } = document.activeElement?.dataset || {};
  const box = document.activeElement?.closest('#giorni, #bookingList, #calGrid');
  draw();
  const moved = day && $(day) ? $(day).getBoundingClientRect().top - top : 0;
  if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: 'instant' });
  const again = id ? `[data-id="${CSS.escape(id)}"]` : like ? `[data-like="${CSS.escape(like)}"]` : calDay ? `button[data-day="${calDay}"]` : null;
  if (box && again) box.querySelector(again)?.focus({ preventScroll: true });
}

/* ---------- Dati derivati ---------- */

const passes = (e) => (!state.zone || e.zone === state.zone) && (!state.gen || GROUP[e.cat] === state.gen);

function monthEvents({ filtered = true } = {}) {
  return state.all.filter((e) => e.date.startsWith(state.month) && e.date >= todayIso() && e.date <= (state.cachedTo || state.lastDay)
    && (!filtered || passes(e)));
}

function monthReminders() {
  const [y, m] = state.month.split('-').map(Number);
  const start = state.month === todayIso().slice(0, 7) ? todayIso() : `${state.month}-01`;
  const end = [isoDay(new Date(y, m, 0)), state.cachedTo || state.lastDay].sort()[0];
  return bookingReminders(state.all, state.alerts, start, end).filter(({ event: e }) => passes(e));
}

/* ---------- Render ---------- */

function render() {
  state.active = null;
  renderSummary();
  renderDays();
  renderCalendar();
  measureCalendar();
  onScroll();
}

function renderSummary() {
  const list = monthEvents();
  const total = monthEvents({ filtered: false }).length;
  const parts = [];
  if (state.cachedTo) parts.push(`Eventi fino a ${dayLong(parseDay(state.cachedTo))}, carico gli altri…`);
  else if (!total) parts.push('Il programma di questo mese non è ancora disponibile.');
  else parts.push(list.length === total ? `${total} eventi da qui a fine mese.` : `${list.length} eventi su ${total} con i filtri scelti.`);
  if (state.lastScan) {
    const d = new Date(state.lastScan);
    parts.push(`Aggiornato il ${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}.`);
  }
  $('summary').textContent = parts.join(' ');
}

function renderFilters() {
  const zones = [['', 'Tutte le zone'], ...Object.entries(ZONE)];
  $('zoneFilter').innerHTML = zones.map(([k, v]) =>
    `<button type="button" data-zone="${k}" aria-pressed="${state.zone === k}" class="chip shrink-0">${v}</button>`).join('');
  const gens = [['', 'Tutti i generi'], ...GROUPS.map((g) => [g.key, g.label])];
  $('catFilter').innerHTML = gens.map(([k, v]) =>
    `<button type="button" data-gen="${k}" aria-pressed="${state.gen === k}" class="chip inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">${k ? ICON[k] : ''}${v}</button>`).join('');
  $('legend').innerHTML = GROUPS.map((g) => `<span>${ICON[g.key]}${g.label}</span>`).join('')
    + '<span><i class="cal-dot"></i>da prenotare in anticipo</span>';

  $('zoneFilter').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.zone = b.dataset.zone; renderFilters(); render();
  };
  $('catFilter').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.gen = b.dataset.gen; renderFilters(); render();
  };
}

function renderCalendar() {
  const [y, m] = state.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const now = todayIso();
  const byDay = {};
  monthEvents().forEach((e) => (byDay[e.date] ||= []).push(e));
  const remDays = new Set(monthReminders().map((r) => r.date));

  $('mTitle').textContent = monthTitle(first);
  const i = state.months.indexOf(state.month);
  $('prevMonth').disabled = i <= 0;
  $('nextMonth').disabled = i >= state.months.length - 1;

  const cells = [];
  for (let k = 0; k < (first.getDay() + 6) % 7; k++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(`${state.month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);

  $('calGrid').innerHTML = cells.map((day, k) => {
    const r = Math.floor(k / 7);
    const rowPast = cells.slice(r * 7, r * 7 + 7).every((x) => !x || x < now);
    const extra = [rowPast ? 'past-row' : ''];
    if (!day) return `<span class="${['cd', 'out', ...extra].join(' ')}" data-row="${r}"></span>`;
    const evs = byDay[day] || [];
    const past = day < now;
    const open = !past && day <= state.lastDay && (evs.length || remDays.has(day));
    const gs = GROUPS.map((g) => g.key).filter((g) => evs.some((e) => GROUP[e.cat] === g));
    const book = evs.some((e) => e.booking_required && bookingNotice(e, state.alerts));
    const cls = ['cd', ...extra, past ? 'past' : '', !past && !open ? 'empty' : '', day === now ? 'today' : '',
      book ? 'book' : ''].filter(Boolean).join(' ');
    const label = `${dayLong(parseDay(day))}: ${state.cachedTo && day > state.cachedTo ? 'in caricamento' : evs.length ? `${evs.length} eventi, ${gs.map((g) => GROUPS.find((x) => x.key === g).label).join(', ')}` : 'nessun evento'}${book ? ', da prenotare' : ''}`;
    const inner = `<span class="n">${parseDay(day).getDate()}</span><span class="ic">${gs.slice(0, 3).map((g) => ICON[g]).join('')}${gs.length > 3 ? `<span class="more">+${gs.length - 3}</span>` : ''}</span>`;
    return open
      ? `<button type="button" class="${cls}" data-row="${r}" data-day="${day}" aria-label="${esc(label)}">${inner}</button>`
      : `<span class="${cls}" data-row="${r}" data-day="${day}" aria-label="${esc(label)}">${inner}</span>`;
  }).join('');
}

function tags(ev, { withCat = true, withBooking = true } = {}) {
  const b = withBooking && bookingNotice(ev, state.alerts);
  return [
    b ? `<span class="tag ${b.level === 'fortnight' ? 'bg-porfido text-white' : 'bg-enrosadira text-porfido-scuro'}">${esc(b.text)}</span>` : '',
    ev.is_new ? '<span class="tag bg-abete text-white">Nuovo</span>' : '',
    withCat && ev.cat ? `<span class="tag bg-calcare text-nebbia ring-1 ring-crinale">${esc(CAT[ev.cat] || ev.cat)}</span>` : '',
  ].join('');
}

function renderDays() {
  const box = $('giorni');
  const days = groupByDay(monthEvents());
  const remByDay = {};
  monthReminders().forEach((r) => (remByDay[r.date] ||= []).push(r));
  // Un giorno può avere solo avvisi e nessun evento
  Object.keys(remByDay).forEach((d) => { if (!days.some(([day]) => day === d)) days.push([d, []]); });
  days.sort((a, b) => a[0].localeCompare(b[0]));
  if (!days.length) {
    if (state.cachedTo && `${state.month}-31` > state.cachedTo) {
      box.innerHTML = '<p class="mt-8 text-nebbia">Carico gli eventi…</p>';
      return;
    }
    const filtered = state.zone || state.gen;
    box.innerHTML = `
      <div class="mt-8 rounded-2xl border border-dashed border-crinale p-8 text-center">
        <p class="text-lg">${filtered ? 'Nessun evento con questi filtri.' : 'Nessun evento in questi giorni.'}</p>
        ${filtered ? '<button id="resetFilters" class="btn-ghost mt-4">Mostra tutti gli eventi</button>' : ''}
      </div>`;
    $('resetFilters')?.addEventListener('click', () => { state.zone = ''; state.gen = ''; renderFilters(); render(); });
    return;
  }
  box.innerHTML = days.map(([day, evs]) => `
    <section id="g-${day}" data-day="${day}" class="pt-7" aria-labelledby="h-${day}">
      <h2 id="h-${day}" class="font-display text-[2rem] font-extrabold leading-none">
        ${esc(cap(dayLong(parseDay(day))))}
        ${daysUntil(day) === 0 ? '<span class="ml-2 align-middle font-sans text-sm font-semibold text-porfido">oggi</span>' : ''}
      </h2>
      ${evs.length ? `<ul class="mt-3 divide-y divide-crinale border-y border-crinale">${evs.map(row).join('')}</ul>` : ''}
      ${remByDay[day] ? `<ul class="mt-2 grid gap-1" aria-label="Avvisi di prenotazione">${remByDay[day].map(reminderRow).join('')}</ul>` : ''}
    </section>`).join('');
  box.querySelectorAll('button[data-id]').forEach((b) =>
    b.addEventListener('click', () => openEvent(state.all.find((e) => e.id === b.dataset.id))));
}

/* ---------- Calendario fissato: si rimpicciolisce con lo scorrimento ----------
   La riduzione dipende solo da quanto si è scorso: il bordo inferiore del calendario sale insieme alla lista
   finché resta la settimana del giorno visibile. Lo spazio occupato nella pagina non cambia mentre si scorre,
   quindi la lista non si sposta e non ci sono scatti. */

const ROW = 46;        // altezza di una settimana a calendario ridotto (vedi .cd in styles.css)
let size = null;       // misure del calendario intero e ridotto
let lockUntil = 0;
let settle = null;
let ticking = false;

// Posizione del calendario nella pagina prima che si agganci in alto (16px = mt-4 di .cal)
const calStart = () => $('summary').getBoundingClientRect().bottom + scrollY + 16;

/** 0 = mese intero, 1 = solo la settimana */
const collapse = () => (size ? Math.max(0, Math.min(1, (scrollY - calStart()) / (size.full - size.small))) : 0);

function measureCalendar() {
  const cal = $('cal'); const panel = $('calIn'); const view = $('calView'); const grid = $('calGrid');
  const keep = size && collapse() > 0 ? size.full : 0;   // durante lo scorrimento lo spazio nella pagina resta quello di prima
  panel.style.height = 'auto';
  view.style.height = 'auto';
  cal.style.setProperty('--p', 0);
  const full = panel.offsetHeight;
  const gridHeight = grid.offsetHeight;
  cal.style.setProperty('--p', 1);
  const small = panel.offsetHeight - grid.offsetHeight - $('calFilters').offsetHeight + ROW + 7;
  const top = grid.getBoundingClientRect().top;
  const tops = {};
  grid.querySelectorAll('[data-row]').forEach((c) => { tops[c.dataset.row] ??= c.getBoundingClientRect().top - top; });
  size = { full: keep || full, small, grid: keep ? gridHeight + keep - full : gridHeight, tops };
  cal.style.height = `${small}px`;
  cal.style.marginBottom = `${size.full - small}px`;
  document.documentElement.style.setProperty('--cal-pad', `${small + 12}px`);
}

function paintCalendar() {
  if (!size) return;
  const cal = $('cal');
  const grid = $('calGrid');
  const p = collapse();
  const day = state.active || document.querySelector('#giorni section[data-day]')?.dataset.day;
  const row = (day && grid.querySelector(`[data-day="${day}"]`)?.dataset.row) || '0';
  cal.classList.toggle('compact', p === 1);
  cal.style.setProperty('--p', p.toFixed(4));
  $('calIn').style.height = `${size.full - (size.full - size.small) * p}px`;
  $('calView').style.height = `${size.grid + (ROW - size.grid) * p}px`;
  grid.style.transform = `translateY(${-size.tops[row] * p}px)`;
  grid.querySelectorAll('.cd').forEach((c) => {
    c.classList.toggle('on', c.dataset.row === row);
    c.classList.toggle('sel', p === 1 && !!state.active && c.dataset.day === state.active);
  });
}

function onScroll() {
  ticking = false;
  if (!size) return;
  if (Date.now() >= lockUntil) {
    state.active = null;
    if (collapse() === 1) {
      const line = $('cal').getBoundingClientRect().top + size.small + 30;
      for (const s of document.querySelectorAll('#giorni section[data-day]')) {
        if (s.getBoundingClientRect().top <= line) state.active = s.dataset.day; else break;
      }
    }
  }
  paintCalendar();
}
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });

function resizeCalendar() { if (size) { measureCalendar(); paintCalendar(); } }
addEventListener('resize', resizeCalendar);
document.fonts?.ready.then(resizeCalendar);

$('calGrid').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-day]'); if (!b) return;
  lockUntil = Date.now() + 1200;
  clearTimeout(settle);
  settle = setTimeout(onScroll, 1250);
  state.active = b.dataset.day;
  paintCalendar();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $(`g-${b.dataset.day}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
});

for (const [id, step] of [['prevMonth', -1], ['nextMonth', 1]]) {
  $(id).addEventListener('click', () => {
    state.month = state.months[state.months.indexOf(state.month) + step];
    lockUntil = 0;
    scrollTo({ top: 0 });
    render();
  });
}
$('calTop').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));

// Avviso di prenotazione: voce compatta, interlinea stretta, porta alla scheda dell'evento
function reminderRow(r) {
  const ev = r.event;
  const d = parseDay(ev.date);
  const when = `${weekdayShort(d)} ${d.getDate()} ${monthShort(d)}${ev.time ? ' ' + hhmm(ev.time) : ''}`;
  return `
    <li>
      <button data-id="${esc(ev.id)}" class="grid w-full grid-cols-[3.75rem_1fr] items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-[0.875rem] leading-tight sm:grid-cols-[4.5rem_1fr] sm:gap-5 ${r.level === 'fortnight' ? 'bg-enrosadira/70' : 'bg-enrosadira/35'} hover:bg-enrosadira">
        <span class="font-semibold text-porfido">Prenota</span>
        <span class="min-w-0"><span class="font-semibold">${esc(ev.title)}</span> <span class="text-nebbia">· ${esc(when)}, ${esc(placeOf(ev))}</span> <span class="whitespace-nowrap font-medium text-porfido-scuro">· ${esc(r.text)}</span></span>
      </button>
    </li>`;
}

/* ---------- Mi piace ---------- */

function likeButton(ev, extra = '') {
  if (!state.likesOn) return '';
  const { likes = 0, liked = false } = state.likes[ev.id] || {};
  return `
    <button type="button" data-like="${esc(ev.id)}" data-extra="${extra}" aria-pressed="${liked}"
      aria-label="${liked ? 'Togli il mi piace' : 'Mi piace'}: ${likes}"
      class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold tabular-nums transition-colors ${liked ? 'bg-enrosadira/60 text-porfido' : 'text-nebbia hover:bg-white hover:text-porfido'} ${extra}">
      ${heartSvg(liked)}<span>${likes || ''}</span>
    </button>`;
}

function refreshLike(id) {
  const ev = state.all.find((e) => e.id === id);
  document.querySelectorAll(`[data-like="${CSS.escape(id)}"]`).forEach((b) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = likeButton(ev, b.dataset.extra);
    const fresh = tmp.firstElementChild;
    const hadFocus = document.activeElement === b;
    b.replaceWith(fresh);
    if (hadFocus) fresh.focus();
  });
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-like]'); if (!b) return;
  const id = b.dataset.like;
  const before = state.likes[id] || { likes: 0, liked: false };
  likedNow.add(id);
  // Aggiorno subito, poi allineo con il database
  state.likes[id] = { liked: !before.liked, likes: before.likes + (before.liked ? -1 : 1) };
  refreshLike(id);
  try { state.likes[id] = await toggleLike(id); }
  catch { state.likes[id] = before; }
  refreshLike(id);
  if (state.all.length && !state.cachedTo) saveEvents();
});

// Riga evento. Quelli segnati "da prenotare" in /admin: colore diverso e interlinea stretta
function row(ev) {
  const b = bookingNotice(ev, state.alerts);
  const pink = b && ev.booking_required;
  const g = GROUP[ev.cat];
  const t = tags(ev, { withBooking: false, withCat: false });
  return `
    <li class="flex items-center gap-2 ${pink ? 'my-1 rounded-lg px-2 ' + (b.level === 'fortnight' ? 'bg-enrosadira/85' : 'bg-enrosadira/45') : ''}">
      <button data-id="${esc(ev.id)}" class="group grid min-w-0 flex-1 text-left ${pink ? 'grid-cols-[3.1rem_1fr_auto] gap-2 py-1.5 leading-tight' : 'grid-cols-[3.75rem_1fr_auto] gap-3 py-4 sm:grid-cols-[4.5rem_1fr_auto] sm:gap-5'}">
        <span class="font-display font-extrabold leading-none tabular-nums ${pink ? 'text-[1.2rem] text-porfido' : 'text-[1.625rem]'} ${ev.time ? '' : 'text-nebbia/50'}">${ev.time ? hhmm(ev.time) : '—'}</span>
        <span class="min-w-0">
          <span class="block font-semibold group-hover:text-porfido ${pink ? 'text-[0.95rem] leading-tight' : 'text-[1.125rem] leading-snug'}">${esc(ev.title)}</span>
          <span class="block text-nebbia ${pink ? 'text-[0.8125rem]' : 'mt-0.5 text-[0.9375rem]'}">${esc(placeOf(ev))}</span>
          ${pink ? `<span class="block text-xs font-bold text-porfido-scuro">${esc(b.text)}</span>`
            : b ? '<span class="mt-1 block text-[0.8125rem] font-semibold text-porfido">Biglietto consigliato</span>' : ''}
          ${t ? `<span class="mt-2 flex flex-wrap gap-1.5">${t}</span>` : ''}
        </span>
        <span class="pt-0.5 text-nebbia [&>svg]:size-5" title="${esc(CAT[ev.cat] || '')}">${ICON[g] || ''}</span>
      </button>
      ${likeButton(ev)}
    </li>`;
}

function renderBookingRail() {
  const soon = state.all
    // Solo gli eventi segnalati dall'admin: gli avvisi automatici stanno già nell'agenda
    .filter((e) => e.booking_required && daysUntil(e.date) >= 0 && bookingNotice(e, state.alerts))
    .sort((a, b) => a.date.localeCompare(b.date));
  $('bookingRail').classList.toggle('hidden', !soon.length);
  $('bookingList').innerHTML = soon.map((ev) => {
    const b = bookingNotice(ev, state.alerts);
    const urgent = b.level === 'fortnight';
    return `
      <li class="w-[17rem] shrink-0 snap-start">
        <button data-id="${esc(ev.id)}" class="flex h-full w-full flex-col rounded-2xl p-4 text-left ${urgent ? 'bg-porfido text-white' : 'bg-enrosadira text-abete'}">
          <span class="font-display text-[2.5rem] font-black leading-none tabular-nums">${b.days === 0 ? 'oggi' : b.days === 1 ? '1 giorno' : `${b.days} giorni`}</span>
          <span class="mt-1 text-sm ${urgent ? 'text-white/80' : 'text-porfido-scuro'}">${esc(b.text)}</span>
          <span class="mt-4 line-clamp-2 font-semibold leading-snug">${esc(ev.title)}</span>
          <span class="mt-1 text-sm ${urgent ? 'text-white/80' : 'text-nebbia'}">${esc(cap(dayLong(parseDay(ev.date))))}${ev.time ? ', ' + hhmm(ev.time) : ''}</span>
        </button>
      </li>`;
  }).join('');
  $('bookingList').querySelectorAll('button[data-id]').forEach((b) =>
    b.addEventListener('click', () => openEvent(state.all.find((e) => e.id === b.dataset.id))));
}

/* ---------- Dialoghi ---------- */

function openEvent(ev) {
  if (!ev) return;
  const d = parseDay(ev.date);
  $('evWhen').textContent = `${cap(dayLong(d))}${ev.time ? ', ore ' + hhmm(ev.time) : ''}`;
  $('evTitle').textContent = ev.title;
  $('evPlace').textContent = placeOf(ev);
  $('evTags').innerHTML = tags(ev);
  const desc = ev.full_description || ev.description;
  $('evDesc').textContent = desc || 'Trovi programma, prezzi e biglietti sulla pagina dell’evento.';
  $('evDesc').classList.toggle('text-nebbia', !desc);
  $('evSource').textContent = ev.source ? `Fonte: ${ev.source}` : '';
  $('evLikeSlot').innerHTML = likeButton(ev, 'border border-crinale px-4 py-2.5');

  const link = $('evLink');
  link.hidden = !ev.link;
  if (ev.link) {
    link.href = ev.link;
    link.textContent = ev.booking_required ? 'Prenota sulla pagina dell’evento' : 'Apri la pagina dell’evento';
  }
  $('eventDialog').showModal();
}

document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
});

setupMonths();
showCached();
requireAccess().then((ok) => (ok ? init() : hideCached()));
