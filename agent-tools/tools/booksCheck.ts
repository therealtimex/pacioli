/**
 * Issue 361: what the last check of the ledger found that Pacioli didn't
 * write. It reads only: the owner turns the record on, off, or starts it
 * again (../ledgerRecordActs.ts), and decides what a finding means.
 */
import { booksCheckPage, manyChanged, NOT_PROVEN } from '../booksCheck';
import { s } from '../spec';
import type { ReadTool } from '../types';

export const getBooksCheckTool: ReadTool = {
  name: 'get_books_check',
  kind: 'read',
  description:
    "Whether ledger or stock rows were changed in the company file by something other than Pacioli, as the last check found it. Read `say` first. `state`: never (the owner never turned the record on, so Pacioli doesn't notice such changes: say that, never \"nothing was changed\"), on, or off. `since` (on): rows count as they were then; nothing is known about the time before. `running`: a check is on its way and what stands here is from the one before. `checkedAt`: the last check that ended, null when none has. `failedAt`: a later one that didn't end, so nothing is known by it. `lastClean`: the last check without a finding; `foundAt`: the first check that found what is open. The change happened between the two, which tells the Human whether a return was made before or after it. `count`: how many documents; `unnamed`: one of them is rows that name no document, so say findings, not documents; `documents`: the first 50, the latest dated first: `schemaName` and `name` (null for those rows), `date` (as Pacioli wrote it), `now` (only if a row has another date now; empty: it is no date), `first` (the earliest day whose figures may be changed: every return, statement or closing up to that day or a later one is concerned; empty: all of them), `what` (changed, missing, added; backAgain: an earlier check found it changed, and now it is as before), `rows` (ledger, stock; after a changed stock row the cost of goods sold later may be wrong too), `since` (when a check first found it), `without` (the check before that one, which didn't find it), `closed` (that first day is closed), `outOfBalance` (debit less credit now, null when they match, unreadable when a value is no amount), `approval` or `batch` (the approval that shows what was approved: get_approval, get_approval_batch). `months`: YYYY-MM of all of them, as written and as they are now; `undated`: one has no usable date, so it may concern every period. `lockDate`: the last closed day. `account`: every changed row has this one account now, so perhaps only its name was changed. `interrupted`: an update of Pacioli was cut off, which may explain it. `other`: recordGone (the record was taken out of the file), recordChanged (the record itself was changed), notByOwner (it was turned on, off or started again, and not by the owner), triggers (something in the file changes rows by itself), tables (the tables of the rows were made in another way), damaged (SQLite finds the file damaged: the owner asks whoever looks after the computer). `acts`: what the owner did, the latest first: on, off, again (they accepted `documents` changed documents as they are; `named`: the first 50), each with when (`at`), who (`by`) and `reason`. A finding stays until the owner accepts it on the page. You can't, and you never suggest it to make the finding go away. Say what was found in these words, never fraud or tampering, and never guess who did it: a program or a repair does this too. Until the owner has decided: don't post, cancel or correct a document named here, and put no backup in place. `notProven`: what no check shows; say it with every result, also with one that found nothing.",
  input: s.object({}),
  async run({ fyo }) {
    const { seen: _, needs: _needs, ...page } = await booksCheckPage(fyo);
    return { say: inWords(page), ...page, notProven: NOT_PROVEN };
  },
};

type Page = Omit<Awaited<ReturnType<typeof booksCheckPage>>, 'seen' | 'needs'>;
const day = (at: string | null) => (at ?? '').slice(0, 10);

function inWords(p: Page): string {
  const found = p.count
    ? `${manyChanged(
        p
      )} outside Pacioli. Tell the owner before you go on with these books.`
    : p.other.length
    ? 'Something was changed in the company file outside Pacioli (`other`). Tell the owner before you go on with these books.'
    : '';
  if (p.state === 'never')
    return "Pacioli doesn't record changes made outside it in this company: whether there were any isn't known. The owner can turn that on, on the page Changes outside Pacioli.";
  if (p.state === 'off')
    return `The owner turned the record off on ${day(
      p.acts[0]?.at ?? null
    )}: changes made outside Pacioli since then aren't known. ${found}`.trim();
  if (found) return found;
  if (p.failedAt)
    return `The last check didn't end, so whether something was changed isn't known. ${
      p.checkedAt
        ? `The one of ${day(p.checkedAt)} found nothing.`
        : 'None has ended yet.'
    }`;
  if (!p.checkedAt)
    return `No check has ended since the record was started on ${day(
      p.since
    )}: whether something was changed isn't known yet.${
      p.running ? ' One is on its way: ask again in a moment.' : ''
    }`;
  return `No ledger or stock row was changed outside Pacioli between ${day(
    p.since
  )} and ${day(p.checkedAt)}, as far as the check can see (\`notProven\`).`;
}
