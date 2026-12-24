import { sb } from './lib/supabase.js';
import { parseDay } from './lib/dates.js';
import { esc } from './lib/events.js';
import { requireAccess } from './lib/gate.js';
import { addRanking, host } from './lib/ranking.js';

/*
 * Siti letti dalle scansioni (tabella public.scan_sources).
 * Tutti vedono l'elenco; l'admin (sessione aperta da /admin) accende/spegne, aggiunge ed elimina.
 * Gli agenti di scansione leggono la stessa tabella: aggiungono fonti (added_by = 'claude')
 * e spengono quelle con errori ripetuti.
 * L'elenco parte dal ranking (vedi lib/ranking.js), calcolato qui sugli eventi visibili nel sito.
 * La priorità, che decide cosa leggono le scansioni, è la posizione nel ranking: nel database la ricalcola
 * recompute_scan_priority() (supabase/fonti.sql) a ogni scansione, con la stessa regola di byPriority.
 */

const $ = (id) => document.getElementById(id);
const REGION = { 'alto-adige': 'Alto Adige', trento: 'Trento' };
const KIND = { eventi: 'Eventi vari', musica: 'Musica', teatro: 'Teatro', cinema: 'Cinema' };
const COLS = [
  { k: 'name', l: 'Sito' }, { k: 'ranking', l: 'Ranking', num: true }, { k: 'found', l: 'Eventi', num: true, wide: true },
  { k: 'fresh', l: 'Novità', num: true, wide: true }, { k: 'priority', l: 'Priorità' }, { k: 'region', l: 'Area', wide: true },
  { k: 'kind', l: 'Tipo', wide: true }, { k: 'status', l: 'Stato', wide: true }, { k: 'last_checked', l: 'Controllo', wide: true },
];
const NUM = new Set(COLS.filter((c) => c.num).map((c) => c.k));

const state = { rows: [], admin: false, region: '', sort: { k: 'ranking', dir: -1 } };
let events = null;   // null = conteggi non disponibili

const flash = (t) => { $('flash').textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => ($('flash').textContent = ''), 3500); };
const byPriority = () => [...state.rows].sort((a, b) =>
  (b.ranking ?? 0) - (a.ranking ?? 0) || (b.found ?? 0) - (a.found ?? 0) || a.priority - b.priority || a.id - b.id);
const n = (x) => (x == null ? '–' : x.toLocaleString('it-IT'));
const rank = (rows) => (events ? addRanking(rows, events) : rows);
const val = (r, k) => (k === 'region' ? REGION[r.region] : k === 'kind' ? KIND[r.kind] || r.kind : r[k]);

// Tutti gli eventi visibili, anche passati, a pagine di 1000 (limite dell'API)
async function loadFound() {
  const all = [];
  for (;;) {
    const { data, error } = await sb.from('events_site').select('id,source,link,first_seen_at').order('id').range(all.length, all.length + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}

async function load() {
  const [{ data, error }, found] = await Promise.all([
    sb.from('scan_sources').select('*').order('priority').order('id'),
    loadFound().catch((e) => { console.error(e); return null; }),
  ]);
  if (error) { $('summary').textContent = 'Non riesco a caricare l’elenco dei siti. Ricarica la pagina.'; console.error(error); return; }
  events = found;
  state.rows = rank(data);
  if (!events) {
    if (NUM.has(state.sort.k)) state.sort = { k: 'priority', dir: 1 };
    flash('Non riesco a contare gli eventi: l’elenco è in ordine di priorità.');
  }
  render();
}

function render() {
  const on = state.rows.filter((r) => r.enabled).length;
  const byClaude = state.rows.filter((r) => r.added_by === 'claude').length;
  $('summary').textContent = `${state.rows.length} siti, ${on} accesi.${byClaude ? ` ${byClaude} aggiunti dall’agente di scansione.` : ''} Tocca un’intestazione per ordinare.`;

  $('regionFilter').innerHTML = [['', 'Tutte le aree'], ...Object.entries(REGION)]
    .map(([k, l]) => `<button type="button" class="chip" data-region="${k}" aria-pressed="${state.region === k}">${l}</button>`).join('');

  const { k, dir } = state.sort;
  $('head').innerHTML = COLS.map((c) =>
    `<th class="${c.wide ? 'max-sm:hidden' : ''}${c.num || c.k === 'priority' ? ' num' : ''}" aria-sort="${k === c.k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-sort="${c.k}">${c.l}</button></th>`).join('')
    + (state.admin ? '<th class="plain">Acceso</th><th class="plain"><span class="sr-only">Azioni</span></th>' : '');

  const order = byPriority();
  const pos = new Map(order.map((r, i) => [r.id, i + 1]));
  const rows = state.rows.filter((r) => !state.region || r.region === state.region).sort((a, b) => {
    if (k === 'priority') return (pos.get(a.id) - pos.get(b.id)) * dir;
    if (NUM.has(k)) return ((a[k] ?? 0) - (b[k] ?? 0)) * dir || pos.get(a.id) - pos.get(b.id);
    const x = val(a, k) ?? '', y = val(b, k) ?? '';
    return String(x).localeCompare(String(y), 'it') * dir || pos.get(a.id) - pos.get(b.id);
  });

  $('rows').innerHTML = rows.map((r) => `
    <tr data-id="${r.id}" class="${r.enabled ? '' : 'off'}">
      <td class="sm:min-w-[13rem]">
        <span class="src-name">${esc(r.name)}</span>${r.added_by === 'claude' ? '<span class="src-badge" title="Aggiunto dall’agente di scansione">agente</span>' : ''}<br>
        <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(host(r.url))}</a>
        <span class="mt-0.5 block text-[0.8125rem] sm:hidden">${n(r.found)} ${r.found === 1 ? 'evento' : 'eventi'} · ${n(r.fresh)} novità</span>
        <span class="mt-0.5 block text-[0.8125rem] text-nebbia sm:hidden">${REGION[r.region] || esc(r.region)} · ${esc(val(r, 'kind'))} · ${esc(r.status)}${r.last_checked ? ` · controllato il ${esc(parseDay(r.last_checked).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }))}` : ''}</span>
        ${r.note ? `<span class="mt-0.5 block text-[0.8125rem] text-nebbia">${esc(r.note)}</span>` : ''}
        ${r.error_count ? `<span class="mt-0.5 block text-[0.8125rem] text-porfido">${r.error_count} ${r.error_count === 1 ? 'errore' : 'errori'} di fila${r.last_error ? `: ${esc(r.last_error)}` : ''}</span>` : ''}
      </td>
      <td class="num font-display text-xl font-extrabold leading-tight">${n(r.ranking)}</td>
      <td class="num max-sm:hidden">${n(r.found)}</td>
      <td class="num max-sm:hidden">${n(r.fresh)}</td>
      <td class="num">${pos.get(r.id)}</td>
      <td class="whitespace-nowrap max-sm:hidden">${REGION[r.region] || esc(r.region)}</td>
      <td class="whitespace-nowrap max-sm:hidden">${esc(val(r, 'kind'))}</td>
      <td class="whitespace-nowrap max-sm:hidden">${esc(r.status)}</td>
      <td class="whitespace-nowrap max-sm:hidden">${r.last_checked ? esc(parseDay(r.last_checked).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })) : '–'}</td>
      ${state.admin ? `
      <td><button type="button" role="switch" class="switch" data-toggle="${r.id}" aria-checked="${r.enabled}" aria-label="${r.enabled ? 'Spegni' : 'Accendi'} ${esc(r.name)}"></button></td>
      <td class="whitespace-nowrap max-sm:whitespace-normal">
        <button type="button" class="src-del" data-del="${r.id}">Elimina</button>
      </td>` : ''}
    </tr>`).join('');
}

/* ---------- Modifiche (solo admin; le policy del database le rifiutano agli altri) ---------- */

$('rows').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.toggle) {
    const r = state.rows.find((x) => x.id === Number(b.dataset.toggle));
    r.enabled = !r.enabled;
    if (r.enabled) r.error_count = 0;
    render();
    const { error } = await sb.from('scan_sources').update({ enabled: r.enabled, error_count: r.error_count, updated_at: new Date().toISOString() }).eq('id', r.id);
    if (error) { flash('Modifica non salvata.'); return load(); }
    return flash(r.enabled ? `${r.name}: acceso.` : `${r.name}: spento, le scansioni lo saltano.`);
  }
  if (b.dataset.del) {
    const r = state.rows.find((x) => x.id === Number(b.dataset.del));
    if (!confirm(`Eliminare "${r.name}" dall’elenco? Per non leggerlo più basta spegnerlo.`)) return;
    const { error } = await sb.from('scan_sources').delete().eq('id', r.id);
    if (error) return flash('Eliminazione non riuscita.');
    state.rows = state.rows.filter((x) => x !== r);
    render();
    flash(`${r.name} eliminato.`);
  }
});

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const row = {
    name: $('nName').value.trim(), url: $('nUrl').value.trim(), region: $('nRegion').value, kind: $('nKind').value,
    note: $('nNote').value.trim() || null, priority: Math.max(0, ...state.rows.map((x) => x.priority)) + 10, added_by: 'admin',
  };
  const { data, error } = await sb.from('scan_sources').insert(row).select().single();
  if (error) return flash(error.code === '23505' ? 'Questo indirizzo è già nell’elenco.' : 'Sito non aggiunto.');
  state.rows = rank([...state.rows, data]);
  e.target.reset();
  render();
  flash(`${data.name} aggiunto. Salirà quando le scansioni ci trovano eventi.`);
});

$('head').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-sort]'); if (!b) return;
  const k = b.dataset.sort;
  state.sort = { k, dir: state.sort.k === k ? -state.sort.dir : NUM.has(k) ? -1 : 1 };
  render();
});
$('regionFilter').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-region]'); if (!b) return;
  state.region = b.dataset.region; render();
});

async function init() {
  const { data: session } = await sb.auth.getSession();
  if (session?.session) {
    const { data: isAdmin } = await sb.rpc('is_admin');
    state.admin = !!isAdmin;
  }
  $('adminHint').classList.toggle('hidden', !state.admin);
  $('addForm').classList.toggle('hidden', !state.admin);
  load();
}

requireAccess().then((ok) => ok && init());
