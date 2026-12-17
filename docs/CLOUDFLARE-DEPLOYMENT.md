# ALEX — Cloudflare deployment checklist

This branch is a compatibility prototype. The workflow validates a local Workers runtime only; it does not create Cloudflare resources or deploy anything.

## Required Cloudflare resources

1. Create a Cloudflare D1 database named `alex-assistente-app` (choose a unique name if it already exists).
2. In `wrangler.jsonc`, keep the binding name `ALEX_DB`, change `database_name` to the exact remote database name, and replace the local placeholder `database_id` with the ID returned by Cloudflare. Do not commit credentials or secrets.
3. Apply the SQL migrations in `migrations/` to the remote database before enabling traffic.
4. Configure the Worker with the two cron schedules already declared in `wrangler.jsonc`: every 15 minutes for push reminders and every 30 minutes for overdue-task rescheduling.

Do not use a paid Workers plan. Confirm the account remains on the Free plan before creating resources. D1 quotas apply and writes/reads can fail when daily limits are reached.

## Public variables

- `ALEX_APP_URL`: final HTTPS origin of the deployed ALEX app, with no trailing slash.
- `GOOGLE_REDIRECT_URI`: optional; defaults to `ALEX_APP_URL/api/auth/callback/google`.
- `TODOIST_REDIRECT_URI`: optional; defaults to `ALEX_APP_URL/api/auth/callback/todoist`.
- `ENABLE_BANKING_REDIRECT_URI`: optional; defaults to `ALEX_APP_URL/api/banking/enable/callback`.
- `VAPID_SUBJECT`: optional contact URI for Web Push; defaults to the owner email if available.

## Required secrets / credentials

Set these as encrypted Worker secrets, never as plain text in Git:

- `AUTH_SECRET` — at least 32 characters, used to seal OAuth/session and private records.
- `ALEX_OWNER_EMAIL` — exact verified Google account authorized as the ALEX owner.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- `CRON_SECRET` — long random secret shared by the scheduled Worker and protected cron routes.
- `GEMINI_API_KEY` — planning/chat provider.
- `FIRECRAWL_API_KEY` — external research provider; usage can incur charges, so keep the existing user-consent and credit-limit controls enabled.
- `ENABLE_BANKING_APP_ID` and `ENABLE_BANKING_PRIVATE_KEY` — only if the banking integration is to be enabled.
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` — only if push notifications are to be enabled.

## OAuth provider configuration

After the final HTTPS app domain is known, register these exact callback URLs in the corresponding provider consoles:

- Google: ``ALEX_APP_URL` + `/api/auth/callback/google``
- Todoist: ``ALEX_APP_URL` + `/api/auth/callback/todoist``
- Enable Banking: ``ALEX_APP_URL` + `/api/banking/enable/callback``

The Todoist client metadata endpoint is ``ALEX_APP_URL` + `/oauth/client-metadata.json``. The app URL and callback values must match exactly, including HTTPS and path.

## Safe activation order

1. Create/bind D1 and apply migrations.
2. Add the public URL variable and encrypted secrets.
3. Register OAuth callback URLs with Google, Todoist and Enable Banking.
4. Run the compatibility workflow and require all smoke tests to pass.
5. Test Google OAuth with the owner account and verify the encrypted session survives a Worker restart.
6. Test Todoist OAuth and Enable Banking only when their credentials are available.
7. Test a real push subscription and delivery.
8. Verify both Cron Triggers execute in the remote Worker.
9. Only then attach the production domain / switch traffic.

No step in this document authorizes a paid plan, paid API usage, or a production cutover. Do not copy secrets into GitHub files or chat messages.
