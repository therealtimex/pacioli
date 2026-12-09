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

export interface CredentialReadRow {
  id: string;
  credential: string;
  credentialKind: string;
  at: string | null;
  route: string;
  path: string;
  query: Record<string, string> | null;
}

/** A credential's reads, newest first. */
export async function listCredentialReads(
  fyo: Fyo,
  credential: string,
  opts: { limit?: number; offset?: number } = {}
): Promise<{ total: number; reads: CredentialReadRow[] }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.CredentialRead, {
    fields: [
      'name',
      'credential',
      'credentialKind',
      'readAt',
      'route',
      'path',
      'query',
    ],
    filters: { credential },
    orderBy: 'name',
    order: 'desc',
  })) as Record<string, unknown>[];
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 100;
  return {
    total: rows.length,
    reads: rows.slice(offset, offset + limit).map((r) => {
      let query: Record<string, string> | null = null;
      try {
        query = r.query ? (JSON.parse(String(r.query)) as never) : null;
      } catch {
        query = null; // cut at 500 characters: no longer JSON
      }
      return {
        id: String(r.name),
        credential: String(r.credential),
        credentialKind: String(r.credentialKind),
        at: r.readAt ? new Date(r.readAt as string).toISOString() : null,
        route: String(r.route),
        path: String(r.path),
        query,
      };
    }),
  };
}
