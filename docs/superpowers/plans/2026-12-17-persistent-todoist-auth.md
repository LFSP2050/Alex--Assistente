# Persistent Todoist Session Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow orchestration to recognize an existing encrypted persistent Todoist session without weakening same-origin or read-only protections.

**Architecture:** Make the request guard asynchronous and resolve Google/Todoist cookie sessions plus the existing persistent Todoist session. Extract the pure authorization decision into a small JavaScript module tested with Node's built-in test runner.

**Tech Stack:** Next.js 15, TypeScript, Node.js 22, node:test.

**Spec:** `docs/superpowers/specs/2026-12-17-persistent-todoist-auth-design.md`

## Global Constraints
- Preserve exact same-origin validation.
- Never expose access or refresh tokens.
- No new dependencies or paid services.
- Keep orchestration operations read-only; do not merge or deploy Production.
- A persistent Todoist lookup failure must not reject a valid Google cookie session.

## Review Focus
- Google-only cookie remains accepted when Blob is unavailable.
- Todoist-only cookie remains accepted.
- Persistent Google and Todoist sessions are accepted without cookies.
- No provider session remains rejected.
- Cross-origin and missing-origin requests remain rejected before session lookup.

---

### Task 1: Add regression tests and test runner

**Files:**
- Create: `lib/alex-auth-policy.mjs`
- Create: `tests/alex-auth-policy.test.mjs`
- Modify: `package.json`
- Modify: `.github/workflows/validate-agent-registry.yml`

**Interfaces:**
- Produces `hasAlexProviderSession({ googleSession, todoistSession, persistentTodoistSession }) -> boolean`.

- [ ] Add tests for each provider session path and no-session denial.
- [ ] Add `npm test` using `node --test tests/*.test.mjs`.
- [ ] Run tests in GitHub Actions before the Next.js build.

### Task 2: Make the request guard resolve persistent Todoist sessions

**Files:**
- Modify: `lib/alex-auth.ts`
- Modify: `app/api/orchestrator/plan/route.ts`
- Modify: `app/api/orchestrator/execute/route.ts`

**Interfaces:**
- `requireAlexRequest(request: NextRequest): Promise<NextResponse | null>`.
- Both route handlers must await the guard.
- Persistent Todoist lookup errors are ignored only for fallback resolution; a valid Google cookie still authorizes the request.

- [ ] Run the regression tests and full CI build.
- [ ] Inspect the final diff and confirm writes remain blocked.

### Task 3: Verify and report

- [ ] Confirm latest branch SHA and pull-request checks.
- [ ] Report Preview/deployment blockers separately; do not bypass Vercel quota or protection.
