import { TOAST_MS } from './config';

let timer = 0;

/** Shows a short message at the bottom of the page (announced politely to screen readers). */
export function toast(message: string): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  window.clearTimeout(timer);
  timer = window.setTimeout(() => el.classList.remove('is-visible'), TOAST_MS);
}

export async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${label} copied`);
  } catch {
    toast('Copying is blocked here: select the text and copy it');
  }
}
