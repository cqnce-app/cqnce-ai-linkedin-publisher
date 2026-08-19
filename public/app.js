/* eslint-disable no-unused-vars -- apiFetch/pollWhile are globals consumed by inline <script> blocks on server-rendered pages, not from this file */

function getCsrfToken() {
  const match = document.cookie.match(/(?:^|; )csrf_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function apiFetch(url, options = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() }, options.headers || {});
  const res = await fetch(url, Object.assign({}, options, { headers }));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || body.error || `Request failed (HTTP ${res.status})`);
  }
  return body;
}

function pollWhile(predicate, fn, intervalMs) {
  const tick = async () => {
    if (!predicate()) return;
    await fn();
    setTimeout(tick, intervalMs);
  };
  setTimeout(tick, intervalMs);
}
