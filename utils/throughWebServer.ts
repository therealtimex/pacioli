import type { IncomingHttpHeaders } from 'http';

/**
 * Headers a web server in front of Pacioli adds to what it passes on: these,
 * and any X-Forwarded-… header (X-Forwarded-For, -Proto, -Host, -Port, …).
 */
export const WEB_SERVER_HEADERS = [
  'x-forwarded-for',
  'x-forwarded-proto',
  'x-forwarded-host',
  'x-forwarded-port',
  'forwarded',
  'x-real-ip',
  'via',
] as const;

/**
 * Whether a request came through a web server: one of its headers is there,
 * whatever it says, also empty. What it says is never read. Used only to
 * refuse more (the agent tools without a key), never to let anything in.
 */
export function throughWebServer(headers: IncomingHttpHeaders): boolean {
  return Object.keys(headers).some(
    (name) =>
      name.startsWith('x-forwarded-') ||
      (WEB_SERVER_HEADERS as readonly string[]).includes(name)
  );
}

/**
 * Whether a socket's far end is this computer (127.0.0.0/8, ::1, ::ffff:127.x).
 * The main listener binds 127.0.0.1 only (server/config.ts HOST), so today
 * this always holds there; it keeps the keyless ways shut if that ever
 * changes (core-dev, v0.4.94). `undefined`: no socket (a call in the same
 * process); a request passes '' when Node gives none (a closed socket).
 */
export function fromThisComputer(remoteAddress: string | undefined): boolean {
  if (remoteAddress === undefined) return true;
  const a = remoteAddress.toLowerCase().replace(/^::ffff:/, '');
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}
