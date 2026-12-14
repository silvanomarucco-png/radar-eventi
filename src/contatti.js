import { sb } from './lib/supabase.js';

/** Versione dell'informativa mostrata: viene salvata con il messaggio come prova della presa visione */
export const PRIVACY_VERSION = '2026-12-14';

const form = document.getElementById('contactForm');
const msg = document.getElementById('formMsg');
const btn = form.querySelector('button');

function say(text, error = false) {
  msg.textContent = text;
  msg.className = `text-[0.9375rem] ${error ? 'text-porfido' : 'text-abete'}`;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = form.elements;

  if (f.website.value) return say('Grazie, messaggio inviato.'); // bot: fingo l'invio e non salvo nulla

  if (!f.email.checkValidity()) { f.email.focus(); return say('Inserisci un indirizzo email valido.', true); }
  if (!f.message.value.trim()) { f.message.focus(); return say('Scrivi il messaggio.', true); }
  if (!f.privacy.checked) { f.privacy.focus(); return say("Per inviare serve la presa visione dell'informativa privacy.", true); }

  btn.disabled = true;
  say('Invio…');
  const { error } = await sb.rpc('submit_contact', {
    p_email: f.email.value.trim(),
    p_message: f.message.value.trim(),
    p_privacy_ack: f.privacy.checked,
    p_privacy_version: PRIVACY_VERSION,
    p_newsletter: f.newsletter.checked,
  });
  btn.disabled = false;

  if (error) {
    console.error(error);
    return say(error.code === '22023' ? error.message : 'Invio non riuscito. Riprova più tardi.', true);
  }
  form.reset(); // le caselle tornano NON spuntate
  say('Grazie, messaggio inviato. Ti risponderemo all\'email indicata.');
});
