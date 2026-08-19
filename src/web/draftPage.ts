import { env } from '../config/env.js';
import type { Draft, Authorization, Publication, AuditEvent } from '../domain/types.js';
import { escapeHtml } from './escape.js';
import { renderPage } from './layout.js';

const STEPS: Array<{ key: string; label: string; statuses: string[] }> = [
  { key: 'draft', label: '1. Draft', statuses: ['DRAFT', 'READY_FOR_APPROVAL'] },
  { key: 'pending', label: '2. Human review', statuses: ['APPROVAL_PENDING'] },
  { key: 'decided', label: '3. Decision', statuses: ['APPROVED', 'REJECTED', 'EXPIRED'] },
  { key: 'publish', label: '4. Publish', statuses: ['PUBLISHING', 'PUBLISHED', 'PUBLISH_FAILED'] },
];

function stepBar(status: string): string {
  const order = [
    'DRAFT',
    'READY_FOR_APPROVAL',
    'APPROVAL_PENDING',
    'APPROVED',
    'REJECTED',
    'EXPIRED',
    'PUBLISHING',
    'PUBLISHED',
    'PUBLISH_FAILED',
  ];
  const currentIndex = order.indexOf(status);
  return `<div class="steps">${STEPS.map((step) => {
    const stepMaxIndex = Math.max(...step.statuses.map((s) => order.indexOf(s)));
    const isActive = step.statuses.includes(status);
    const isDone = !isActive && currentIndex > stepMaxIndex;
    const cls = isActive ? 'active' : isDone ? 'done' : '';
    return `<div class="step ${cls}">${step.label}</div>`;
  }).join('')}</div>`;
}

function auditTable(events: AuditEvent[]): string {
  if (events.length === 0) return '<p class="lede">No audit events yet.</p>';
  const rows = events
    .map(
      (e) => `<tr>
        <td>${new Date(e.createdAt).toLocaleString()}</td>
        <td>${escapeHtml(e.type)}</td>
        <td>${escapeHtml(e.actor)}</td>
        <td class="hash">${escapeHtml(e.metadata ? e.metadata.slice(0, 160) : '')}</td>
      </tr>`,
    )
    .join('');
  return `<table class="audit"><thead><tr><th>When</th><th>Event</th><th>Actor</th><th>Metadata</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function renderDraftPage(data: {
  draft: Draft & { contentHashShort: string };
  authorization: Authorization | null;
  publication: Publication | null;
  auditTrail: AuditEvent[];
  mockPending: boolean;
}): string {
  const { draft, authorization, publication, auditTrail, mockPending } = data;
  const editable = draft.status === 'DRAFT' || draft.status === 'READY_FOR_APPROVAL';
  const canRequestApproval = editable;
  const canReopen = !['DRAFT', 'PUBLISHING', 'PUBLISHED'].includes(draft.status);

  let statusPanel = '';
  if (draft.status === 'APPROVAL_PENDING') {
    statusPanel = `<div class="callout warn">Waiting for human authorization on cQnce${
      authorization ? ` (request <span class="hash">${escapeHtml(authorization.cqnceRequestId)}</span>)` : ''
    }. Editing is locked — the exact content above is what was sent for approval.</div>`;
    if (mockPending && authorization) {
      statusPanel += `
        <div class="panel">
          <h2>Approve on cQnce mobile app (simulated)</h2>
          <p class="lede">CQNCE_MODE=mock — this stands in for the biometric approval a human would perform on the real cQnce app.</p>
          <div class="actions">
            <button id="approve-btn">Approve</button>
            <button id="reject-btn" class="danger">Reject</button>
          </div>
          <div class="field-error" id="decide-error"></div>
        </div>
        <script>
          async function decide(status) {
            const errorEl = document.getElementById('decide-error');
            errorEl.textContent = '';
            try {
              await apiFetch('/api/mock/cqnce/${authorization.cqnceRequestId}/decide', {
                method: 'POST',
                body: JSON.stringify({ decision: status, approvedBy: 'demo-reviewer@cqnce.app' }),
              });
              window.location.reload();
            } catch (err) {
              errorEl.textContent = err.message;
            }
          }
          document.getElementById('approve-btn').addEventListener('click', () => decide('APPROVED'));
          document.getElementById('reject-btn').addEventListener('click', () => decide('REJECTED'));
        </script>`;
    }
  } else if (draft.status === 'APPROVED' && authorization) {
    statusPanel = `<div class="callout ok">
      Authorized by <strong>${escapeHtml(authorization.approvedBy || 'unknown')}</strong> at ${authorization.approvedAt ? new Date(authorization.approvedAt).toLocaleString() : ''}.
      ${authorization.signedDecision ? `<br /><span class="hash">signed decision: ${escapeHtml(authorization.signedDecision.slice(0, 64))}...</span>` : ''}
    </div>
    <div class="actions"><button id="publish-btn">Publish now</button></div>
    <div class="field-error" id="publish-error"></div>
    <script>
      document.getElementById('publish-btn').addEventListener('click', async () => {
        const errorEl = document.getElementById('publish-error');
        errorEl.textContent = '';
        try {
          await apiFetch('/api/drafts/${draft.id}/publish', { method: 'POST' });
          window.location.reload();
        } catch (err) {
          errorEl.textContent = err.message;
        }
      });
    </script>`;
  } else if (draft.status === 'REJECTED' && authorization) {
    const reason = authorization.decisionPayload ? (JSON.parse(authorization.decisionPayload).reason ?? null) : null;
    statusPanel = `<div class="callout warn">Rejected${reason ? `: ${escapeHtml(reason)}` : '.'}</div>`;
  } else if (draft.status === 'EXPIRED') {
    statusPanel = `<div class="callout warn">The authorization window expired before a decision arrived.</div>`;
  } else if (draft.status === 'PUBLISHING') {
    statusPanel = `<div class="callout">Publishing to LinkedIn...</div>
    <script>setTimeout(() => window.location.reload(), 2000);</script>`;
  } else if (draft.status === 'PUBLISHED' && publication) {
    statusPanel = `<div class="callout ok">
      Published as <span class="hash">${escapeHtml(publication.linkedinPostId || '')}</span>.
      ${publication.linkedinPostUrl ? `<br /><a class="link" href="${escapeHtml(publication.linkedinPostUrl)}" target="_blank" rel="noopener">${escapeHtml(publication.linkedinPostUrl)}</a>` : ''}
    </div>`;
  } else if (draft.status === 'PUBLISH_FAILED' && publication) {
    statusPanel = `<div class="callout warn">Publishing failed: ${escapeHtml(publication.error || 'unknown error')}</div>`;
  }

  const body = `
  <p><a class="link" href="/">&larr; All drafts</a></p>
  <h1>${escapeHtml(draft.title || 'Untitled draft')}</h1>
  <span class="status-pill status-${draft.status}">${draft.status.replace(/_/g, ' ')}</span>
  <span class="hash">contentHash #${draft.contentHashShort}</span>
  ${stepBar(draft.status)}
  ${statusPanel}

  <section class="panel">
    <h2>Exact content</h2>
    <div class="post-preview">${escapeHtml(draft.text)}</div>
    ${draft.firstComment ? `<p><strong>First comment:</strong></p><div class="post-preview">${escapeHtml(draft.firstComment)}</div>` : ''}
    ${draft.externalUrl ? `<p><strong>Link:</strong> <a class="link" href="${escapeHtml(draft.externalUrl)}">${escapeHtml(draft.externalUrl)}</a></p>` : ''}
    ${draft.mediaUrl ? `<p><strong>Media (${escapeHtml(draft.mediaType)}):</strong> <a class="link" href="${escapeHtml(draft.mediaUrl)}">${escapeHtml(draft.mediaUrl)}</a></p>` : ''}
    <p class="hash">Account: ${escapeHtml(draft.linkedinAccountId)} · Full hash: ${escapeHtml(draft.contentHash)}</p>
  </section>

  ${
    editable
      ? `<section class="panel">
    <h2>Edit</h2>
    <form id="edit-form">
      <label for="text">Post text</label>
      <textarea id="text" name="text">${escapeHtml(draft.text)}</textarea>
      <label for="firstComment">First comment</label>
      <textarea id="firstComment" name="firstComment">${escapeHtml(draft.firstComment)}</textarea>
      <label for="externalUrl">Link</label>
      <input type="url" id="externalUrl" name="externalUrl" value="${escapeHtml(draft.externalUrl)}" />
      <div class="actions">
        <button type="submit">Save changes</button>
        ${canRequestApproval ? '<button type="button" id="request-approval-btn" class="secondary">Request human authorization</button>' : ''}
      </div>
      <div class="field-error" id="edit-error"></div>
    </form>
  </section>
  <script>
    document.getElementById('edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorEl = document.getElementById('edit-error');
      errorEl.textContent = '';
      const form = e.target;
      try {
        await apiFetch('/api/drafts/${draft.id}', {
          method: 'PUT',
          body: JSON.stringify({ text: form.text.value, firstComment: form.firstComment.value || null, externalUrl: form.externalUrl.value || null }),
        });
        window.location.reload();
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });
    ${
      canRequestApproval
        ? `document.getElementById('request-approval-btn').addEventListener('click', async () => {
      const errorEl = document.getElementById('edit-error');
      errorEl.textContent = '';
      try {
        await apiFetch('/api/drafts/${draft.id}/request-approval', { method: 'POST' });
        window.location.reload();
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });`
        : ''
    }
  </script>`
      : canReopen
        ? `<section class="panel">
    <h2>Edit</h2>
    <p class="lede">This draft is frozen. Reopening it for editing invalidates any pending or approved authorization — a new one will be required.</p>
    <div class="actions"><button id="reopen-btn" class="secondary">Edit &amp; resubmit</button></div>
    <div class="field-error" id="reopen-error"></div>
    <script>
      document.getElementById('reopen-btn').addEventListener('click', async () => {
        const errorEl = document.getElementById('reopen-error');
        errorEl.textContent = '';
        try {
          await apiFetch('/api/drafts/${draft.id}/reopen', { method: 'POST' });
          window.location.reload();
        } catch (err) {
          errorEl.textContent = err.message;
        }
      });
    </script>
  </section>`
        : ''
  }

  <section class="panel">
    <h2>Audit trail</h2>
    ${auditTable(auditTrail)}
  </section>
  ${
    draft.status === 'APPROVAL_PENDING'
      ? `<script>pollWhile(() => true, async () => { const res = await fetch('/api/drafts/${draft.id}'); const data = await res.json(); if (data.draft.status !== '${draft.status}') window.location.reload(); }, 3000);</script>`
      : ''
  }
  `;

  return renderPage(draft.title || 'Draft', body, env.NODE_ENV === 'development' ? '' : '');
}
