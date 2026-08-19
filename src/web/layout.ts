import { env } from '../config/env.js';

function modeBadge(label: string, mode: string): string {
  const cls = mode === 'mock' ? 'mock' : 'real';
  return `<span class="badge ${cls}">${label}: ${mode}</span>`;
}

export function renderPage(title: string, bodyHtml: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} · cQnce AI LinkedIn Publisher</title>
  <link rel="stylesheet" href="/public/app.css" />
  <script src="/public/app.js" defer></script>
  ${extraHead}
</head>
<body>
  <header class="top">
    <div class="container">
      <a class="brand" href="/">AI LinkedIn Publisher × cQnce</a>
      <div class="modes">
        ${modeBadge('AI', env.AI_MODE)}
        ${modeBadge('cQnce', env.CQNCE_MODE)}
        ${modeBadge('LinkedIn', env.LINKEDIN_MODE)}
      </div>
    </div>
  </header>
  <main class="container">
    ${bodyHtml}
  </main>
</body>
</html>`;
}
