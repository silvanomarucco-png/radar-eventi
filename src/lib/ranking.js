/*
 * Ranking dei siti scansionati: eventi trovati × (2 × (novità della settimana + 1)).
 * Il +1 evita lo zero quando non ci sono novità, il 2 dà peso alle novità.
 */
export const NEW_DAYS = 7;
export const ranking = (found, fresh) => found * (2 * (fresh + 1));

export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const plain = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Dominio, tra quelli in elenco, da cui arriva un evento (null se nessuno).
 * Prima conta la fonte scritta dalla scansione ("DrinBZ", "ticketone.it / …"), poi il link:
 * un evento letto su DrinBZ può rimandare a una biglietteria esterna.
 */
export function siteOf(ev, hosts) {
  const src = String(ev.source ?? '').toLowerCase();
  const named = hosts.filter((h) => src.includes(h)).sort((a, b) => src.indexOf(a) - src.indexOf(b))[0]
    || hosts.find((h) => plain(src) === plain(h.replace(/\.[^.]+$/, '')));
  if (named) return named;
  const link = host(ev.link);
  return hosts.find((h) => link === h || link.endsWith(`.${h}`)) || null;
}

/** Aggiunge found, fresh e ranking a ogni sito. Le pagine dello stesso dominio condividono il conteggio. */
export function addRanking(sources, events, now = Date.now()) {
  const hosts = [...new Set(sources.map((s) => host(s.url)).filter(Boolean))];
  const count = new Map(hosts.map((h) => [h, { found: 0, fresh: 0 }]));
  const since = now - NEW_DAYS * 864e5;
  events.forEach((ev) => {
    const c = count.get(siteOf(ev, hosts)); if (!c) return;
    c.found += 1;
    if (ev.first_seen_at && Date.parse(ev.first_seen_at) >= since) c.fresh += 1;
  });
  return sources.map((s) => {
    const { found, fresh } = count.get(host(s.url)) || { found: 0, fresh: 0 };
    return { ...s, found, fresh, ranking: ranking(found, fresh) };
  });
}
