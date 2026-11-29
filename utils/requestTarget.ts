/**
 * The path and query of an HTTP request, read as a path on this server.
 *
 * `new URL(req.url, base)` reads a target that starts with `//` (or `/\`,
 * which URL parsing treats the same) as protocol-relative: `//` throws, and
 * `//evil.example/x` takes `evil.example` as the host and routes on `/x`.
 * Here the target must be origin-form (one leading `/`, no backslash in the
 * path), and is parsed against a fixed local base, so the route a request
 * matches never depends on a host written into its path.
 *
 * Callers turn a refusal into their own response (server/http.ts: an
 * HttpError, so a 4xx JSON answer, never a 500).
 */

/** The longest request target (path and query) read; longer is refused. */
export const MAX_REQUEST_TARGET = 8 * 1024;

const LOCAL_BASE = 'http://127.0.0.1';

export type RequestTarget =
  | { ok: true; pathname: string; query: URLSearchParams }
  | { ok: false; status: 404 | 400 | 414; code: string; message: string };

export function parseRequestTarget(raw: string | undefined): RequestTarget {
  const target = raw ?? '/';
  if (target.length > MAX_REQUEST_TARGET) {
    return {
      ok: false,
      status: 414,
      code: 'uri_too_long',
      message: `The request path is longer than ${MAX_REQUEST_TARGET} characters`,
    };
  }
  const path = target.split('?', 1)[0];
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    return {
      ok: false,
      status: 404,
      code: 'not_found',
      message: 'No route for that path',
    };
  }
  const unreadable = {
    ok: false as const,
    status: 400 as const,
    code: 'bad_request',
    message: 'The request path cannot be read',
  };
  let url: URL;
  try {
    url = new URL(`${LOCAL_BASE}${target}`);
  } catch {
    return unreadable;
  }
  // Belt and braces: the base's host, whatever the target held.
  if (url.origin !== LOCAL_BASE) return unreadable;
  return { ok: true, pathname: url.pathname, query: url.searchParams };
}

/** decodeURIComponent, or null for malformed percent-encoding. */
export function decodePathPart(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}
