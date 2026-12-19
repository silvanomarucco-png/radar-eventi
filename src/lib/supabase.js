import { createClient } from '@supabase/supabase-js';

// La chiave "publishable" è pubblica per progetto: la protezione dei dati è affidata alle policy RLS
// (vedi supabase/setup.sql). Si possono sovrascrivere con le variabili VITE_* su Netlify.
const URL = import.meta.env.VITE_SUPABASE_URL || 'https://svpsyanfvsosnukacpmp.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_ilIYL44z1gP7rM1z_TYg1Q_pxbxlIdg';

// Sito protetto: il codice di accesso (da un link ?accesso=… o dalla password) resta nel browser
// e viaggia in ogni richiesta nell'header x-site-token, che il database controlla.
// Il codice resta anche nell'indirizzo della pagina: su iPhone l'icona creata con
// "Aggiungi alla schermata Home" ha una memoria separata dal browser e conosce solo l'indirizzo,
// quindi senza il codice lì dentro chiederebbe di nuovo la password.
// (Referrer-Policy in netlify.toml evita che il codice arrivi ai siti esterni.)
const TOKEN_KEY = 'radarEventi.accesso';
const TOKEN_PARAM = 'accesso';

function readAccessToken() {
  const fromLink = new globalThis.URL(location.href).searchParams.get(TOKEN_PARAM);
  if (fromLink) {
    saveAccessToken(fromLink);
    return fromLink;
  }
  let stored = null;
  try { stored = localStorage.getItem(TOKEN_KEY); } catch { /* navigazione privata */ }
  if (stored) setTokenInAddress(stored);
  return stored;
}

function setTokenInAddress(token) {
  const url = new globalThis.URL(location.href);
  if (token) url.searchParams.set(TOKEN_PARAM, token);
  else url.searchParams.delete(TOKEN_PARAM);
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}

export function saveAccessToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* navigazione privata: vale per questa visita */ }
  if (!token) setTokenInAddress(null);   // link revocato: via anche dall'indirizzo
}

export const accessToken = readAccessToken();

export const sb = createClient(URL, KEY, accessToken ? { global: { headers: { 'x-site-token': accessToken } } } : {});

/** Indirizzo del magic link con un codice di accesso */
export const accessLinkUrl = (token) => `${location.origin}/?accesso=${encodeURIComponent(token)}`;

export const DEFAULT_ALERTS = { month: true, fortnight: true };
export const DEFAULT_WEEKS = 1;
export const MAX_WEEKS = 8;

export async function loadSettings() {
  const { data, error } = await sb.from('app_settings').select('key,value');
  if (error) throw error;
  const map = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
  return {
    // Settimane da mostrare, contate in blocchi di 7 giorni a partire da oggi
    weeksAhead: Math.min(MAX_WEEKS, Math.max(1, Number(map.weeks_ahead) || DEFAULT_WEEKS)),
    alerts: { ...DEFAULT_ALERTS, ...(map.booking_alerts || {}) },
  };
}

export async function loadEvents(from, to) {
  const { data, error } = await sb
    .from('events_site')
    .select('*')
    .gte('date', from)
    .lte('date', to)
    .order('date')
    .order('time', { nullsFirst: false });
  if (error) throw error;
  return data || [];
}
