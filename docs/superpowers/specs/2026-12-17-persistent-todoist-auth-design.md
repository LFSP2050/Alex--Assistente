# Persistent Todoist Session Authentication Design

## Intent
Allow ALEX's read-only orchestrator endpoints to authenticate users whose Todoist connection is stored in the existing encrypted private Blob session, even when the browser session cookie is absent.

## Goals
- Preserve the existing same-origin requirement.
- Accept a valid Google session cookie/persistent session or a valid Todoist session cookie/persistent session.
- Keep provider tokens encrypted and never expose them to the client.
- Preserve read-only execution and the existing write-confirmation boundary.
- Add automated regression tests and run them in CI.

## Non-goals
- Independent ALEX identity or login system.
- Changing OAuth scopes, token storage format, or provider permissions.
- Enabling writes, publishing social posts, or changing deployment protection.
- Adding a new paid service or dependency.

## Approaches
1. Keep cookie-only authentication: simplest, but rejects a valid persistent Todoist connection.
2. Resolve the existing encrypted persistent Todoist session during auth: reuses current storage and refresh architecture; selected.
3. Add a separate ALEX session system: broader scope and unnecessary for this defect.

## Design
Make requireAlexRequest asynchronous. Check request origin first; then check the Google cookie and Todoist cookie. If neither exists, attempt to load the existing persistent Google and Todoist sessions independently. A Blob lookup failure must not invalidate an otherwise valid Google session. Deny with 401 only when no valid provider session is available. Update every caller to await the guard. Extract a small pure session-policy helper so Node's built-in test runner can test the acceptance rules without network or secrets.

## Constraints
- Use existing Next.js/TypeScript stack and Node.js built-in test runner.
- No new runtime or development dependencies.
- All orchestration execution remains read-only.
- Deployment Protection remains enabled; no Production deploy.
