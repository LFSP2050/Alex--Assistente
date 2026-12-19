# ALEX isolated Cloudflare staging deployment

This marker requests the repository's guarded deployment workflow on `cloudflare/metricool-port`.

Scope: isolated Cloudflare Workers Free staging and EU D1 only. Vercel Production and social publishing remain untouched.

Business Manager addition: deploy the isolated `/business` dashboard, authenticated API and private encrypted D1 storage. The workflow must pass the local build, contract tests and route-authentication smoke checks before any remote migration or Worker deployment.

Dashboard correction: remove the accidental literal newline between the JARVIS and Business Manager navigation links.


## Dashboard Metricool status indicator

- Updated the integration card to consume the live connection state reported by `MetricoolManager` instead of displaying a hard-coded OAuth-pending label.
- The card now shows a verification state during load and then reflects connected/disconnected status. Disconnect and status failures propagate to the card.
- Regression test: `tests/metricool-dashboard-status.test.mjs`.

## Metricool read-only chat dispatcher — 2026-12-19

- Integrates the validated `metricool.read` capability into the central ALEX chat dispatcher.
- Allows read-only brand/network and scheduled-publication queries; creating, editing, deleting, scheduling or publishing content remains blocked.
- Deploy this change to the isolated Cloudflare Workers Free staging environment only; do not modify `main` or Vercel Production.
- Metricool OAuth requests only `mcp:read`; `mcp:write` is not requested. The official authorization-server metadata advertises `mcp:read` as a supported scope.


## Business Manager read-only chat dispatcher — 2026-12-19

- ALEX chat now supports owner-bound `business.read` to inspect the private idea, saved plan and product drafts.
- The central dispatcher rejects write-like Business Manager commands; no product is created or edited by this capability.
- Deploy to isolated Cloudflare Workers Free staging and EU D1 only. Keep `main` and Vercel Production untouched.


## Learning memory read-only dispatcher — 2026-12-19

- Adds owner-scoped `learning.read` to the ALEX chat, displaying up to 50 explicitly user-confirmed encrypted learning records.
- No learning records are created, modified or deleted by the command. No metered AI service is used.
- Deploy to isolated Cloudflare Workers Free staging and EU D1 only. Keep `main` and Vercel Production untouched.

## Cloudflare push reminder D1 support — 2026-12-19

- Enables scheduled push reminders when the isolated Cloudflare Worker has its D1 binding, without relying on Vercel Blob for reminder claims.
- Uses atomic create-only D1 reservations to prevent duplicate reminders; Vercel Blob behavior remains unchanged on Vercel.
- The deployment workflow must pass all local smoke tests before applying remote D1 migrations or deploying the Worker.
- Deploy only to isolated Cloudflare Workers Free staging and EU D1. Keep `main` and Vercel Production untouched.
