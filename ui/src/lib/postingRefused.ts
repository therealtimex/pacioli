import { ApiError } from './api';
import { documentTypeName } from './docTypes';

/**
 * Issue 259: approving tries the posting; this is what it was refused for.
 * `message` is posting's own reason, in the core's words.
 */
export interface PostingRefused {
  schemaName: string;
  name: string;
  message: string;
  /** Its place in the batch, from 1. */
  place: { at: number; of: number } | null;
  /** The drafts it may be waiting for. */
  waitsFor: { schemaName: string; name: string }[];
}

export function postingRefusedOf(err: unknown): PostingRefused | null {
  if (!(err instanceof ApiError)) return null;
  const details = (err.details ?? {}) as {
    schemaName?: string;
    name?: string;
    waitsFor?: { schemaName: string; name: string }[];
    postingRefused?: {
      message?: string;
      place?: { at: number; of: number };
    };
  };
  const { schemaName, name, postingRefused, waitsFor } = details;
  if (!schemaName || !name || !postingRefused?.message) return null;
  return {
    schemaName,
    name,
    message: postingRefused.message,
    place: postingRefused.place ?? null,
    waitsFor: waitsFor ?? [],
  };
}

type Translate = (
  key: string,
  values?: Record<string, string | number>
) => string;

const nameOf = (d: { schemaName: string; name: string }, t: Translate) =>
  `${documentTypeName(t, d.schemaName)} ${d.name}`;

const mayWaitFor = (r: PostingRefused, t: Translate) =>
  r.waitsFor.length
    ? t('decide.mayWaitFor', {
        documents: r.waitsFor.map((d) => nameOf(d, t)).join(', '),
      })
    : '';

/** The reason filled in for a rejection: the agent reads it there. */
export const refusalReason = (r: PostingRefused, t: Translate): string =>
  [t('decide.wouldRefuse', { reason: r.message }), mayWaitFor(r, t)]
    .filter(Boolean)
    .join(' ');

/** That reason, also when more was written after it: never an approval's. */
export const isRefusalReason = (reason: string, t: Translate): boolean =>
  reason.trim().startsWith(t('decide.wouldRefuse', { reason: '' }).trim());

/** What was refused and why, then the way out. */
export function postingRefusedWords(r: PostingRefused, t: Translate): string {
  const values = {
    document: nameOf(r, t),
    reason: r.message,
  };
  const refused = r.place
    ? t('decide.postRefusedAt', { ...values, at: r.place.at, of: r.place.of })
    : t('decide.postRefused', values);
  const wayOut = r.waitsFor.length
    ? `${mayWaitFor(r, t)} ${t('decide.postThatFirst')}`
    : t('decide.postOtherFirst');
  return `${refused} ${wayOut}`;
}
