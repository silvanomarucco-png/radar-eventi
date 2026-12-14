/**
 * Consenso ai cookie con blocco preventivo, in JavaScript puro (nessuna libreria, nessun CDN).
 *
 * Regola: tutto ciò che non è tecnico parte BLOCCATO e si attiva solo dopo un consenso esplicito
 * alla sua categoria. Scorrere la pagina o continuare a navigare non vale come consenso.
 *
 * Come bloccare uno script di statistica o marketing nell'HTML:
 *   <script type="text/plain" data-consent="statistiche" data-src="/vendor/analytics.js"></script>
 *   <script type="text/plain" data-consent="marketing">  ...codice inline...  </script>
 * Il browser non esegue type="text/plain": questo file lo trasforma in uno script vero solo se
 * la categoria è accettata.
 *
 * Contenuti incorporati (mappe, video, social):
 *   <template data-consent="marketing"><iframe src="…"></iframe></template>
 * Il contenuto del template viene inserito nella pagina solo dopo il consenso.
 *
 * Da codice: import { onConsent } from './consent.js';
 *            onConsent('statistiche', () => { ...carica lo strumento... });
 *
 * Quando aggiungi o cambi un servizio, aggiorna CATEGORIES, la Cookie policy e POLICY_VERSION:
 * cambiando la versione il banner ricompare a tutti.
 */

const KEY = 'radarEventi.consenso';
export const POLICY_VERSION = '2026-12-14';
/** Dopo 6 mesi la scelta scade e il banner viene riproposto (non prima: linee guida Garante 10/6/2021) */
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

export const CATEGORIES = [
  {
    id: 'necessari',
    label: 'Tecnici, sempre attivi',
    desc: 'Servono a far funzionare il sito e a ricordare le scelte che fai tu: questa preferenza, il codice di accesso se il sito è riservato, i tuoi “mi piace”. Non tracciano e non escono da questo sito.',
    required: true,
  },
  {
    id: 'statistiche',
    label: 'Statistiche',
    desc: 'Misurano in forma aggregata come viene usato il sito. Oggi non ne usiamo nessuno.',
    // Nomi di cookie e chiavi localStorage da cancellare se revochi il consenso
    remove: [/^_ga/, /^_gid$/, /^_pk_/, /^_hj/],
  },
  {
    id: 'marketing',
    label: 'Marketing e contenuti di altri siti',
    desc: 'Pubblicità, profilazione, mappe o video incorporati da servizi esterni. Oggi non ne usiamo nessuno.',
    remove: [/^_fbp$/, /^_gcl/, /^IDE$/],
  },
];

const OPTIONAL = CATEGORIES.filter((c) => !c.required).map((c) => c.id);

/* ---------- Stato ---------- */

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved || saved.v !== POLICY_VERSION || !(Date.now() - saved.ts < MAX_AGE_MS)) return null;
    return saved;
  } catch {
    return null;
  }
}

let current = read();
const listeners = [];

/** true solo se l'utente ha accettato esplicitamente quella categoria */
export function hasConsent(category) {
  if (category === 'necessari') return true;
  return !!current?.choices?.[category];
}

/** Esegue fn appena (e solo se) la categoria viene accettata */
export function onConsent(category, fn) {
  if (hasConsent(category)) fn();
  else listeners.push({ category, fn, done: false });
}

function save(choices) {
  const before = current?.choices || {};
  const clean = Object.fromEntries(OPTIONAL.map((id) => [id, !!choices[id]]));
  current = { v: POLICY_VERSION, ts: Date.now(), choices: clean };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* navigazione privata: vale per questa visita */ }

  document.dispatchEvent(new CustomEvent('radar:consenso', { detail: { ...clean } }));

  // Revoca: cancello cookie e dati della categoria e ricarico, così gli script già partiti si fermano
  const revoked = OPTIONAL.filter((id) => before[id] && !clean[id]);
  if (revoked.length) {
    revoked.forEach(clearCategory);
    location.reload();
    return;
  }
  activate();
}

/* ---------- Sblocco degli script e dei contenuti ---------- */

function activate() {
  document.querySelectorAll('script[type="text/plain"][data-consent]').forEach((old) => {
    if (!hasConsent(old.dataset.consent)) return;
    const s = document.createElement('script');
    for (const { name, value } of old.attributes) {
      if (name === 'type' || name === 'data-consent' || name === 'data-src') continue;
      s.setAttribute(name, value);
    }
    if (old.dataset.type) s.type = old.dataset.type;
    if (old.dataset.src) s.src = old.dataset.src;
    else s.textContent = old.textContent;
    old.replaceWith(s);
  });

  document.querySelectorAll('template[data-consent]').forEach((tpl) => {
    if (!hasConsent(tpl.dataset.consent)) return;
    tpl.replaceWith(tpl.content.cloneNode(true));
  });

  for (const l of listeners) {
    if (!l.done && hasConsent(l.category)) { l.done = true; l.fn(); }
  }
}

function clearCategory(id) {
  const patterns = CATEGORIES.find((c) => c.id === id)?.remove || [];
  const matches = (name) => patterns.some((re) => re.test(name));

  const host = location.hostname;
  const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
  for (const raw of document.cookie.split(';')) {
    const name = raw.split('=')[0].trim();
    if (!name || !matches(name)) continue;
    for (const d of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}`;
    }
  }
  try {
    Object.keys(localStorage).filter(matches).forEach((k) => localStorage.removeItem(k));
  } catch { /* niente da cancellare */ }
}

/* ---------- Banner ---------- */

let banner;
let opener;

function buildBanner() {
  const el = document.createElement('section');
  el.className = 'consent-banner';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-labelledby', 'cc-title');
  el.setAttribute('aria-describedby', 'cc-desc');
  el.innerHTML = `
    <div class="relative mx-auto max-w-6xl px-4 py-5 sm:px-6">
      <button type="button" data-cc="reject" class="absolute right-2 top-2 rounded-full p-2 text-2xl leading-none" aria-label="Chiudi e rifiuta i cookie non necessari">×</button>
      <h2 id="cc-title" tabindex="-1" class="pr-10 font-display text-2xl font-extrabold">Cookie e privacy</h2>
      <p id="cc-desc" class="mt-2 max-w-[75ch] text-[0.9375rem] leading-relaxed">
        Usiamo solo strumenti tecnici, necessari al funzionamento del sito. Altri cookie, di statistica o
        marketing, partirebbero solo con il tuo consenso. Puoi accettarli, rifiutarli o scegliere per categoria;
        chiudendo con la × li rifiuti. Puoi cambiare idea quando vuoi da “Preferenze cookie” in fondo a ogni pagina.
        <a href="/cookie.html" class="font-semibold text-porfido underline underline-offset-4">Cookie policy</a> ·
        <a href="/privacy.html" class="font-semibold text-porfido underline underline-offset-4">Privacy policy</a>
      </p>
      <fieldset data-cc-panel hidden class="mt-4 grid gap-2 sm:grid-cols-3">
        <legend class="sr-only">Scegli le categorie</legend>
        ${CATEGORIES.map((c) => `
          <label class="flex items-start gap-3 rounded-xl border border-crinale p-3 ${c.required ? 'opacity-80' : 'cursor-pointer has-checked:border-abete'}">
            <input type="checkbox" name="${c.id}" class="mt-1 size-5 shrink-0 accent-porfido" ${c.required ? 'checked disabled' : ''}>
            <span><span class="block font-semibold">${c.label}</span><span class="mt-1 block text-sm text-nebbia">${c.desc}</span></span>
          </label>`).join('')}
      </fieldset>
      <div class="mt-4 grid gap-2 sm:grid-cols-3">
        <button type="button" data-cc="reject" class="btn-consent">Rifiuta tutto</button>
        <button type="button" data-cc="customize" class="btn-consent" aria-expanded="false">Personalizza</button>
        <button type="button" data-cc="accept" class="btn-consent">Accetta tutto</button>
      </div>
    </div>`;

  el.addEventListener('click', (e) => {
    const action = e.target.closest('[data-cc]')?.dataset.cc;
    if (!action) return;
    if (action === 'accept') return decide(Object.fromEntries(OPTIONAL.map((id) => [id, true])));
    if (action === 'reject') return decide({});
    if (action === 'customize') return showPanel(true);
    if (action === 'save') {
      const panel = el.querySelector('[data-cc-panel]');
      return decide(Object.fromEntries(OPTIONAL.map((id) => [id, panel.elements[id].checked])));
    }
  });
  // Esc chiude senza cambiare nulla solo se una scelta esiste già; al primo accesso serve una scelta esplicita
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) close();
  });

  document.body.append(el);
  return el;
}

function showPanel(open) {
  const panel = banner.querySelector('[data-cc-panel]');
  const btn = banner.querySelector('[data-cc="customize"], [data-cc="save"]');
  panel.hidden = !open;
  btn.dataset.cc = open ? 'save' : 'customize';
  btn.textContent = open ? 'Salva le mie scelte' : 'Personalizza';
  btn.setAttribute('aria-expanded', String(open));
  if (open) {
    // Le caselle facoltative mostrano la scelta salvata; senza scelta restano vuote (privacy by default)
    for (const id of OPTIONAL) panel.elements[id].checked = hasConsent(id);
    panel.elements[OPTIONAL[0]]?.focus();
  }
  fitPage();
}

function open(fromEl) {
  banner ||= buildBanner();
  opener = fromEl || null;
  showPanel(!!fromEl);
  banner.hidden = false;
  fitPage();
  if (fromEl) banner.querySelector('#cc-title').focus();
}

function close() {
  banner.hidden = true;
  document.body.style.paddingBottom = '';
  opener?.focus();
}

function decide(choices) {
  close();
  save(choices);
}

/** Il banner non deve coprire il footer con i link legali */
function fitPage() {
  document.body.style.paddingBottom = banner.hidden ? '' : `${banner.offsetHeight}px`;
}

/* ---------- Avvio ---------- */

export const openConsentPreferences = open;

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-consent-open]');
  if (btn) { e.preventDefault(); open(btn); }
});
addEventListener('resize', () => banner && !banner.hidden && fitPage());

if (current) activate();
else open();
