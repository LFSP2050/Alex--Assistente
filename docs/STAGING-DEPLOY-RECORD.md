# ALEX isolated staging deployment

This file records the deployment trigger for the isolated Cloudflare Workers Free staging environment.

- Target branch: `feature/voice-app-free`
- Target: isolated Cloudflare Worker `alex-assistente-metricool`
- Production Vercel and `main` are not deployment targets.
- The deployment workflow runs its full build, tests, D1 migrations, security checks, and endpoint smoke tests before publishing.
- Paid providers remain disabled; Firecrawl remains unavailable until a free key is configured.

## Runtime reasoning integration

- The optional OpenAI Responses API adapter is included in this staging revision, but remains disabled unless the owner explicitly configures `ALEX_CLOUDFLARE_OPENAI_ENABLED=true` and an API key.
- No OpenAI key is created, no paid inference is invoked, and Cloudflare Workers AI remains the free runtime provider.
- The deployment includes the validated provider-selection tests and the latest orchestrator/chat integration changes.
