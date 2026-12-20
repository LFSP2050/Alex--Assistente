export function createBrowserReadRequest(source: Request, url: string): Request {
  // Forward only the credentials and origin needed by the protected read endpoint.
  // Never copy framing/compression headers from the larger chat request to the smaller JSON body.
  const headers = new Headers();
  for (const name of ["cookie", "origin"]) {
    const value = source.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("content-type", "application/json");

  return new Request(new URL("/api/browser/read", source.url), {
    method: "POST",
    headers,
    body: JSON.stringify({ url }),
  });
}
