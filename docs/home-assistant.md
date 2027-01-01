# Home Assistant integration

## What is implemented
- Owner-authenticated read of entity IDs, states and friendly names at `GET /api/home`.
- Allowlisted service calls at `POST /api/home`.
- A service call is accepted only with a one-use, five-minute, owner-bound confirmation created by `POST /api/actions/prepare` using action `home.service`.
- Allowed domains/services: light (turn_on, turn_off, toggle), switch (turn_on, turn_off, toggle), cover (open_cover, close_cover, stop_cover), climate (turn_off), scene (turn_on), script (turn_on).

## Required Cloudflare secrets
Set these in the GitHub repository's Actions secrets:
- `ALEX_CLOUDFLARE_HOME_ASSISTANT_URL`: HTTPS origin of Home Assistant, without a path. Use Home Assistant Cloud remote URL or a Cloudflare Tunnel hostname.
- `ALEX_CLOUDFLARE_HOME_ASSISTANT_TOKEN`: a long-lived access token created in the Home Assistant owner profile.

The deployment workflow passes these values to Wrangler as encrypted Worker secrets. They are never stored in source code or D1.

## Connection test
After setting both secrets, run the Cloudflare deployment workflow. Sign in to ALEX as the Google owner and call `GET /api/home`. A successful response has `connected: true` and an `entities` array.

## Important limits
A private LAN address such as `http://homeassistant.local:8123` is not reachable from the Cloudflare Worker and is rejected. Do not expose Home Assistant directly to the public internet; use a trusted HTTPS tunnel or Home Assistant Cloud. No device action is executed without a separate explicit confirmation.
