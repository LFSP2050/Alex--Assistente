# ALEX remote Playwright adapter contract

The optional adapter is a self-hosted HTTPS service configured with the Cloudflare Worker variables:

- `BROWSER_AUTOMATION_URL`: HTTPS endpoint accepting a JSON POST.
- `BROWSER_AUTOMATION_TOKEN`: bearer token shared only between the Worker and the browser service.

The Worker sends:

```json
{
  "operation": "read",
  "url": "https://public.example/",
  "limits": {
    "textCharacters": 24000,
    "links": 40,
    "timeoutMs": 25000
  }
}
```

The service returns `application/json`:

```json
{
  "title": "Page title",
  "url": "https://public.example/",
  "status": 200,
  "text": "Visible page text",
  "truncated": false,
  "links": [
    { "text": "Public link", "url": "https://public.example/path" }
  ]
}
```

## Security requirements for the service

- Accept only HTTP/HTTPS public targets; reject private, loopback, link-local and metadata destinations.
- Revalidate every redirect and every subresource request at connection time; hostname-only checks are insufficient against DNS rebinding.
- Restrict navigation to the requested hostname and its explicitly approved subdomains.
- Run Chromium in an isolated, unprivileged sandbox with no access to host files, cloud metadata, internal networks or credentials.
- Enforce the supplied timeout and output limits; return visible text only, not cookies, storage, headers or secrets.
- Do not implement clicks, form submissions, uploads, downloads, login sessions or other write actions in this read-only contract.
- Require HTTPS and constant-time bearer-token verification; do not log the token or page contents.

The repository includes only the client adapter. It does not deploy or host a browser service. The adapter remains disabled until both Worker variables are configured.
