import { sb, accessToken, saveAccessToken } from './supabase.js';
import { clearCache } from './cache.js';

/**
 * Sito protetto: true se il visitatore può entrare. Altrimenti mostra la richiesta di password
 * e resta in attesa (dopo la password giusta la pagina si ricarica con il nuovo codice).
 */
export async function requireAccess() {
  const { data, error } = await sb.rpc('site_access_status');
  // Database non ancora aggiornato o non raggiungibile: lascio decidere al caricamento dei dati
  if (error || !data || data.ok) return true;
  clearCache();   // senza accesso non restano eventi salvati nel browser
  if (data.token_invalid) saveAccessToken(null);
  showPasswordScreen(!!accessToken && data.token_invalid);
  return false;
}

function showPasswordScreen(linkRevoked) {
  const box = document.createElement('div');
  box.className = 'fixed inset-0 z-50 overflow-y-auto bg-calcare';
  box.innerHTML = `
    <main class="mx-auto mt-[12vh] max-w-sm px-4 pb-16">
      <p class="font-display text-2xl font-extrabold tracking-tight">Radar Eventi</p>
      <h1 class="mt-8 font-display text-5xl font-black leading-none text-porfido">Sito riservato</h1>
      <p class="mt-3 text-nebbia">${linkRevoked
        ? 'Il link che hai usato non è più attivo. Inserisci la password oppure chiedi un nuovo link.'
        : 'Inserisci la password, oppure apri il link di accesso che hai ricevuto.'}</p>
      <form class="mt-6 grid gap-4">
        <label class="grid gap-1 text-sm font-semibold">Password
          <input name="pw" type="password" autocomplete="current-password" required autofocus
            class="rounded-lg border border-crinale bg-white px-3 py-2.5 text-base font-normal">
        </label>
        <button class="btn-primary mt-1 py-3">Entra</button>
        <p class="min-h-5 text-sm text-porfido" role="alert"></p>
      </form>
    </main>`;
  document.body.append(box);
  document.body.style.overflow = 'hidden';
  const form = box.querySelector('form');
  const btn = form.querySelector('button');
  const err = form.querySelector('[role=alert]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    const { data: token, error } = await sb.rpc('site_login', { p_password: form.pw.value });
    btn.disabled = false;
    if (error) { err.textContent = 'Non riesco a verificare la password. Controlla la connessione e riprova.'; return; }
    if (!token) { err.textContent = 'Password non corretta.'; form.pw.select(); return; }
    saveAccessToken(token);
    location.reload();
  });
}
