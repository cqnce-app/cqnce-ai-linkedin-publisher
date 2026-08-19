import type { Draft } from '../domain/types.js';
import { escapeHtml } from './escape.js';
import { renderPage } from './layout.js';

function draftCard(draft: Draft & { contentHashShort: string }): string {
  const excerpt = draft.text.length > 220 ? `${draft.text.slice(0, 217)}...` : draft.text;
  return `
  <a class="draft-card" href="/drafts/${draft.id}">
    <div class="title">${escapeHtml(draft.title || draft.text.slice(0, 60))}</div>
    <div class="excerpt">${escapeHtml(excerpt)}</div>
    <div class="meta">
      <span class="status-pill status-${draft.status}">${draft.status.replace(/_/g, ' ')}</span>
      <span class="hash">#${draft.contentHashShort}</span>
      <span>${new Date(draft.updatedAt).toLocaleString()}</span>
    </div>
  </a>`;
}

export function renderHomePage(drafts: Array<Draft & { contentHashShort: string }>): string {
  const body = `
  <div class="callout">
    <strong>AI can write the post. It can't publish it without you.</strong><br />
    Generate a draft, freeze it, send it to cQnce for a verified human decision, and only then
    does the publisher touch LinkedIn.
  </div>

  <section class="panel">
    <h2>1. Generate a draft</h2>
    <p class="lede">Give the AI a brief. It proposes; it never publishes.</p>
    <form id="generate-form">
      <label for="brief">Brief</label>
      <textarea id="brief" name="brief" required placeholder="e.g. Explain why human-in-the-loop matters for AI agents that take real-world actions."></textarea>

      <label for="title">Internal title (optional)</label>
      <input type="text" id="title" name="title" placeholder="For your own reference, not published" />

      <label for="externalUrl">Link to include (optional)</label>
      <input type="url" id="externalUrl" name="externalUrl" placeholder="https://..." />

      <div class="actions">
        <button type="submit">Generate draft</button>
      </div>
      <div class="field-error" id="generate-error"></div>
    </form>
  </section>

  <section class="panel">
    <h2>Drafts</h2>
    ${drafts.length === 0 ? '<p class="lede">No drafts yet — generate one above.</p>' : drafts.map(draftCard).join('')}
  </section>

  <script>
    document.getElementById('generate-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorEl = document.getElementById('generate-error');
      errorEl.textContent = '';
      const form = e.target;
      const payload = {
        brief: form.brief.value,
        title: form.title.value || null,
        externalUrl: form.externalUrl.value || null,
      };
      try {
        const { draft } = await apiFetch('/api/drafts/generate', { method: 'POST', body: JSON.stringify(payload) });
        window.location.href = '/drafts/' + draft.id;
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });
  </script>
  `;
  return renderPage('Drafts', body);
}
