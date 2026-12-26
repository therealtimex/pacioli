/**
 * Issue 360: whether the approval pages run, the only place where a passkey is
 * added or used. The server knows (server/passkeyListener.ts); a refusal that
 * asks for a passkey says it, or the owner looks for a page that isn't there.
 */
import { AgentToolError } from './errors';

let running: (() => boolean) | null = null;
/** By the server while it runs, and null after it (server/app.ts). */
export function setApprovalPages(is: (() => boolean) | null): void {
  running = is;
}

const OFF =
  "The approval pages, where a passkey is added and used, aren't running: ask the System admin to get them running.";

/**
 * `PASSKEY_REQUIRED`, with `pagesOff` while nobody could add or use one. Only
 * where one is missing: a damaged record, say, isn't mended on those pages.
 */
export function passkeyRequired(
  message: string,
  details: Record<string, unknown> & { reason: string }
): AgentToolError {
  const off = details.reason === 'NO_PASSKEY' && running?.() === false;
  return new AgentToolError(
    'PASSKEY_REQUIRED',
    off ? `${message} ${OFF}` : message,
    off ? { ...details, pagesOff: true } : details
  );
}
