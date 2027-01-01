# ALEX isolated GitHub App executor

The Cloudflare Worker consumes the existing encrypted D1 evolution queue on the existing 30-minute Cron trigger. It does not need a GitHub Actions scheduled workflow, a PAT, or changes to the default branch.

## GitHub App

Create a GitHub App and install it on **LFSP2050/Alex--Assistente only**.

Repository permissions:
- Contents: Read and write (create isolated branch and commit validated files).
- Pull requests: Read and write (open Draft PRs).
- Checks: Read-only (observe CI conclusions).
- Metadata: Read-only (required by GitHub).

Do not grant Actions, Administration, Secrets, Environments, Workflows, Deployments, or organization permissions. Do not grant access to other repositories.

## Cloudflare Worker secrets

Configure these secrets on the isolated Worker:
- `ALEX_GITHUB_APP_ID`
- `ALEX_GITHUB_APP_INSTALLATION_ID`
- `ALEX_GITHUB_APP_PRIVATE_KEY` (PEM private key)

The private key is only used server-side to mint short-lived installation tokens. It is never stored in D1, logged, or returned by an endpoint. The worker skips the queue consumer when any required secret is absent.

## Execution lifecycle

1. A queued D1 job is claimed with compare-and-swap and its patch digest is recorded.
2. The deterministic branch and PR lookup makes retries idempotent: an existing PR is reused, already-committed identical files are skipped, and partially applied updates resume on the same isolated branch.
3. The patch is applied only to `alex/evolution/<job-id>`, after the existing path/content validator.
4. A Draft PR is opened against `cloudflare/metricool-port`.
5. The Worker polls GitHub Check Runs on later Cron invocations.
6. Passing checks move the job to `review_required`; failed checks mark it failed.
7. No merge, production deployment, external publication, secret mutation, permission change, or data deletion is performed.

## Operational constraints

- The existing Worker emergency suspension gate runs before Cron jobs.
- The owner is resolved from the encrypted persistent Google session; the queue prefix is owner-scoped.
- No arbitrary GitHub Actions workflow is created or dispatched.
- CI must run from the PR event already configured for the Cloudflare validation workflow.
- GitHub App credentials must be configured by the repository owner in Cloudflare. This code cannot create or retrieve those secrets.
- The executor is dormant until all three secrets exist. No deployment is performed by this PR.
