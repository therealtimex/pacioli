/**
 * Issue 259: approvals from before it were given without trying the posting,
 * and company files hold them. Runs `fn` as that version did: asking and
 * approving don't try. Posting, its gate and every check are today's.
 *
 * Only for what an old approval meets at posting. Nothing in the product
 * leaves the trial out.
 */
import * as trial from '../postingTrial';

const TRIED = [
  'assertApprovedPosts',
  'assertApprovedBatchPosts',
  'assertWouldPost',
] as const;

export async function approvedEarlier<T>(fn: () => Promise<T>): Promise<T> {
  const module = trial as unknown as Record<string, unknown>;
  const own = TRIED.map((name) => module[name]);
  for (const name of TRIED) module[name] = () => Promise.resolve();
  try {
    return await fn();
  } finally {
    TRIED.forEach((name, i) => {
      module[name] = own[i];
    });
  }
}
