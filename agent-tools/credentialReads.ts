/**
 * Pacioli (#95, plan-95 §2, lead r93 answer 3): every read by a viewer or a
 * named approver is recorded, before it is answered. The owner key's reads
 * stay unrecorded, as before #95.
 *
 * One `CredentialRead` row per request: the credential, when, the route
 * (`trial-balance`, `approvals/:id`, …), the path, and the query as JSON
 * (cut at 500 characters). A write that fails refuses the read
 * (`READ_NOT_RECORDED`, 503): "every view recorded" holds, closed rather
 * than open.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';
import { serialized } from './invoke';
import type { PersonKind } from './personCredential';

export interface ReadingPerson {
  kind: PersonKind;
  id: string;
}

const QUERY_MAX = 500;
let readSeq = 0;

export async function recordCredentialRead(
  fyo: Fyo,
  who: ReadingPerson,
  read: {
    route: string;
    path: string;
    query?: Record<string, string | undefined> | null;
  }
): Promise<string> {
  const query = Object.fromEntries(
    Object.entries(read.query ?? {}).filter(([, v]) => v !== undefined)
  );
  const queryText = Object.keys(query).length
    ? JSON.stringify(query).slice(0, QUERY_MAX)
    : null;
  const background = isBackgroundRead(read.route, query);
  const readAt = new Date();
  // Newest first is by name: the time (13 digits), then this process's
  // count (two reads in one millisecond keep their order), then a random
  // tail (another process in the same millisecond).
  readSeq = (readSeq + 1) % 1_000_000;
  const name = `CRD-${readAt.getTime()}-${String(readSeq).padStart(
    6,
    '0'
  )}-${randomBytes(4).toString('hex')}`;
  try {
    await serialized(() =>
      fyo.doc
        .getNewDoc(ModelNameEnum.CredentialRead, {
          name,
          credential: who.id,
          credentialKind: who.kind,
          readAt,
          route: read.route,
          path: read.path.slice(0, 2000),
          ...(queryText ? { query: queryText } : {}),
          background,
        })
        .sync()
    );
  } catch {
    throw new AgentToolError(
      'READ_NOT_RECORDED',
      'This read could not be recorded, so it was not answered: every read by a viewer or a named approver is recorded. Try again; if it keeps failing, tell the owner.'
    );
  }
  return name;
}

/**
 * #95 r94 (Product/UX S3 1, contract-r94-r139-95 B): the app's own reads,
 * which the owner's read log hides when asked (`background=hide`): the
 * navigation's count polls (`limit=0`), the sign-in reads (session,
 * whoami, the company view) and what was changed outside Pacioli. Only the server's own markers count, never a header a client
 * sends: a viewer can't hide a read from the owner's default view. The
 * record keeps them all.
 */
export function isBackgroundRead(
  route: string,
  query: Record<string, string | undefined> | null | undefined
): boolean {
  // ui-dev's contract answer: the shell reads the company view at every
  // sign-in and reload (App.vue loadCompany), as it does session.
  if (route === 'session' || route === 'whoami' || route === 'company')
    return true;
  // Issue 361: above every return and statement, asked for by the page itself.
  if (route === 'books-check') return true;
  return route === 'approvals' && query?.limit === '0';
}

/** Paging and order: not what was read, so left out of a row's kind. */
const NOT_KEY = new Set([
  'limit',
  'offset',
  'cursor',
  'sort',
  'order',
  'format',
]);

/** The id a route names in its path (approvals/:id, source-file/:sha256). */
const PATH_ID: Record<string, { name: string; at: RegExp }> = {
  'approvals/:id': { name: 'id', at: /^\/api\/approvals\/([^/?]+)/ },
  'source-file': { name: 'sha256', at: /^\/api\/view\/source-file\/([^/?]+)/ },
};

/**
 * What a read was, for the page's words (contract B): the view (the
 * route as recorded), its key parameters (an id from the path, and the
 * query less paging and order), and whether it was a background read.
 */
export function readKindOf(row: {
  route: string;
  path: string;
  query: Record<string, string> | null;
  background: boolean;
}): {
  view: string;
  params: Record<string, string>;
  background: boolean;
} {
  const params: Record<string, string> = {};
  const id = PATH_ID[row.route];
  const m = id?.at.exec(row.path);
  if (id && m) params[id.name] = decodeURIComponent(m[1]);
  for (const [k, v] of Object.entries(row.query ?? {}))
    if (!NOT_KEY.has(k) && typeof v === 'string') params[k] = v;
  return { view: row.route, params, background: row.background };
}

export interface CredentialReadRow {
  id: string;
  credential: string;
  credentialKind: string;
  at: string | null;
  route: string;
  path: string;
  query: Record<string, string> | null;
  kind: ReturnType<typeof readKindOf>;
}

/**
 * A credential's reads, newest first, one page read from the database
 * (agent-dev S4-2: no longer the whole history sliced). `total` counts
 * what the filter keeps; `hidden`, the background reads it left out
 * (0 when they're shown).
 */
export async function listCredentialReads(
  fyo: Fyo,
  credential: string,
  opts: { limit?: number; offset?: number; background?: 'show' | 'hide' } = {}
): Promise<{ total: number; hidden: number; reads: CredentialReadRow[] }> {
  const hide = opts.background === 'hide';
  const filters = hide ? { credential, background: false } : { credential };
  // fyo has no COUNT: the counts read the names only.
  const countOf = async (f: Record<string, unknown>) =>
    (
      await fyo.db.getAllRaw(ModelNameEnum.CredentialRead, {
        fields: ['name'],
        filters: f as never,
      })
    ).length;
  const total = await countOf(filters);
  const hidden = hide ? await countOf({ credential, background: true }) : 0;
  const limit = opts.limit ?? 100;
  const rows = limit
    ? ((await fyo.db.getAllRaw(ModelNameEnum.CredentialRead, {
        fields: [
          'name',
          'credential',
          'credentialKind',
          'readAt',
          'route',
          'path',
          'query',
          'background',
        ],
        filters: filters as never,
        orderBy: 'name',
        order: 'desc',
        limit,
        offset: opts.offset ?? 0,
      })) as Record<string, unknown>[])
    : [];
  return {
    total,
    hidden,
    reads: rows.map((r) => {
      let query: Record<string, string> | null = null;
      try {
        query = r.query ? (JSON.parse(String(r.query)) as never) : null;
      } catch {
        query = null; // cut at 500 characters: no longer JSON
      }
      const route = String(r.route);
      const path = String(r.path);
      const background =
        r.background === true || r.background === 1 || r.background === '1';
      return {
        id: String(r.name),
        credential: String(r.credential),
        credentialKind: String(r.credentialKind),
        at: r.readAt ? new Date(r.readAt as string).toISOString() : null,
        route,
        path,
        query,
        kind: readKindOf({ route, path, query, background }),
      };
    }),
  };
}
