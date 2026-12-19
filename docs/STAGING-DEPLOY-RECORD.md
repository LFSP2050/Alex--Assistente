# ALEX isolated staging deployment

This file records the deployment trigger for the isolated Cloudflare Workers Free staging environment.

- Target branch: `feature/voice-app-free`
- Target: isolated Cloudflare Worker `alex-assistente-metricool`
- Production Vercel and `main` are not deployment targets.
- The deployment workflow runs its full build, tests, D1 migrations, security checks, and endpoint smoke tests before publishing.
- Paid providers remain disabled; Firecrawl remains unavailable until a free key is configured.
