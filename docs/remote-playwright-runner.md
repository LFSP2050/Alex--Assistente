# ALEX remote browser runner

This workflow provides a temporary, GitHub-hosted Playwright Chromium session for read-only inspection of the ALEX public Worker and its development panel.

## Security boundary
- Fixed URL allowlist is defined in `scripts/playwright-smoke.mjs`.
- Read-only navigation and text/console inspection only.
- No authenticated cookies, secrets, arbitrary URLs, shell input, form submission, clicks, downloads, uploads, account changes, merges or deployments.
- GitHub Actions token has `contents: read` only.
- Evidence is uploaded as a short-lived artifact (3 days); no persistent browser profile.

## Trigger
A push to an `alex/evolution/**` branch that changes this workflow, script or documentation starts the runner. The same files are validated on pull requests targeting `cloudflare/metricool-port`.

## Output
The workflow summary and `alex-remote-browser-evidence-<run id>` artifact contain status, final URL, page title, visible text and browser console errors. This is public-site evidence only; it does not grant access to owner-authenticated sessions.
