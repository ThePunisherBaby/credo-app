// views/live.js — Redirects cleanly to Explorar → En Vivo (Radios)
export async function mount() {
  location.replace('#/explore?filter=live');
  return { cleanup() {} };
}
