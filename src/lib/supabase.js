import { createClient } from '@supabase/supabase-js';

// La chiave "publishable" è pubblica per progetto: la protezione dei dati è affidata alle policy RLS
// (vedi supabase/setup.sql). Si possono sovrascrivere con le variabili VITE_* su Netlify.
const URL = import.meta.env.VITE_SUPABASE_URL || 'https://svpsyanfvsosnukacpmp.supabase.co';
const KEY = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_ilIYL44z1gP7rM1z_TYg1Q_pxbxlIdg';

// Sito protetto: il codice di accesso (da un link ?accesso=… o dalla password) resta nel browser
// e viaggia in ogni richiesta nell'header x-site-token, che il database controlla.
const TOKEN_KEY = 'radarEventi.accesso';

function readAccessToken() {
  const url = new globalThis.URL(location.href);
  const fromLink = url.searchParams.get('accesso');
  if (fromLink) {
    saveAccessToken(fromLink);
    url.searchParams.delete('accesso');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    return fromLink;
  }
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function saveAccessToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* navigazione privata: vale per questa visita */ }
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
