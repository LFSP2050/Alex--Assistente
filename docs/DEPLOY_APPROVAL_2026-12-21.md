# Isolated Cloudflare deployment approval

Date: 2026-12-21

The repository owner explicitly authorized integrating PR #85 into `cloudflare/metricool-port` and deploying the isolated Cloudflare Worker. This trigger does not target `main` or Vercel Production.

The deployment workflow may create or bind the EU D1 database `alex-assistente-metricool`, apply its remote migrations, and publish the Worker `alex-assistente-metricool`. It validates the deployed public endpoints after publication.
