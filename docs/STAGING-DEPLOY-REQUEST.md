# ALEX isolated Cloudflare staging deployment

This marker requests the repository's guarded deployment workflow on `cloudflare/metricool-port`.

Scope: isolated Cloudflare Workers Free staging and EU D1 only. Vercel Production and social publishing remain untouched.

Business Manager addition: deploy the isolated `/business` dashboard, authenticated API and private encrypted D1 storage. The workflow must pass the local build, contract tests and route-authentication smoke checks before any remote migration or Worker deployment.

Dashboard correction: remove the accidental literal newline between the JARVIS and Business Manager navigation links.
