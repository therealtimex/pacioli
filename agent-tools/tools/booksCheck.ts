/**
 * Issue 361: what the last check of the documents and the ledger found that
 * Pacioli didn't write. It reads only: the owner turns the record on, off, or starts it
 * again (../ledgerRecordActs.ts), and decides what a finding means.
 */
import {
  booksCheckPage,
  endWords,
  manyChanged,
  notProven,
} from '../booksCheck';
import { s } from '../spec';
import type { ReadTool } from '../types';

export const getBooksCheckTool: ReadTool = {
  name: 'get_books_check',
  kind: 'read',
  description:
    "Whether documents, ledger or stock rows were changed in the company file by something other than Pacioli, as the last check found it. Read `say` first. `state`: never (the owner never turned the record on, so Pacioli doesn't notice such changes: say that, never \"nothing was changed\"), on, or off. `since` (on): rows count as they were then; nothing is known about the time before. `documentsSince` (on): since when invoices, bills, payments, entries and stock documents are compared too, with their lines and tax, and with them the basics: accounts, tax rates, customers and suppliers, addresses, items, bank lines, the owner's decisions about taxes and the settings that returns use; null: only ledger and stock rows are, so say that a changed invoice or tax rate isn't noticed. `running`: a check is on its way and what stands here is from the one before. `checkedAt`: the last check that ended, null when none has. `failedAt`: a later one that didn't end, so nothing is known by it. `lastClean`: the last check without a finding; `foundAt`: the first check that found what is open. The change happened between the two, which tells the Human whether a return was made before or after it. `count`: how many documents and basics, `basics`: how many of them are basics; `unnamed`: one of them is rows that name no document, so say findings, not documents; `documents`: the first 50, basics first, then the latest dated first: `schemaName` and `name` (null for those rows, and for a customer or supplier whose name isn't kept any more), `date` (as Pacioli wrote it), `now` (only if a row has another date now; empty: it is no date), `first` (the earliest day whose figures may be changed: every return, statement or closing up to that day or a later one is concerned; empty: all of them), `what` (changed, missing, added; backAgain: an earlier check found it changed, and now it is as before), `rows` (which part of it: document, the document itself, such as its date, total or what is still owed; lines, also what a payment pays; tax; ledger; stock, after which the cost of goods sold later may be wrong too), `basic` (it is no document: account, tax, party, address, item, bankLine, log (it also says until when the books are closed), setting, asset, decision (what the owner chose, answered or filed for a tax) or other) with `columns` (which fields of it are different now; empty: another one, or it is gone or new). What stood there before is only on the owner's page, and of what can be personal (names, addresses, phone and tax numbers, bank accounts) nowhere but in a backup from before the change: say which field was changed, never look for or repeat an old tax number or bank account. A basic without a date concerns every period: also a changed tax rate moves the VAT return of posted invoices that have several rates. If `basic` is address, party or bankLine: propose no payment to that supplier, and tell the owner to ask them first, by a number from an old paper invoice or the contract, not one from Pacioli. `since` (when a check first found it), `without` (the check before that one, which didn't find it), `closed` (that first day is closed), `outOfBalance` (debit less credit now, null when they match, unreadable when a value is no amount), `approval` or `batch` (the approval that shows what was approved: get_approval, get_batch_approval). `months`: YYYY-MM of all of them, as written and as they are now; `undated`: one has no usable date, so it may concern every period. `lockDate`: the last closed day. `account`: every changed row has this one account now, so perhaps only its name was changed. `interrupted`: an update of Pacioli was cut off, which may explain it. `other`: recordGone (the record was taken out of the file), recordChanged (the record itself was changed), notByOwner (it was turned on, off or started again, and not by the owner), triggers (something in the file changes rows by itself), tables (the tables of the rows were made in another way), damaged (SQLite finds the file damaged: the owner asks whoever looks after the computer). Four more in `other` say that this may not be the company file Pacioli wrote last; `end.findings` has them with `kind`, `from` and `until` (between these two times was written what is missing; it can have earlier dates, so any period is concerned), `seen`, and `back` (since then the newer file is there again): lastMissing (the last entries aren't in the file), otherWay (the file goes on in another way), beforeRecord (it has no record at all), noteUnreadable (Pacioli's note beside the file can't be read). They come in every `state`. Then ask the owner first whether the newer file is still there. If it is gone: enter again only what the owner gives you, with its own dates, and sales invoices in the order of their numbers; never send, issue or pay anything a second time; the owner accepts last. `end.since`: since when Pacioli knows where the record ends; null: it doesn't. `acts`: what the owner did, the latest first: on, documents (they had the documents recorded as well), off, again (they accepted `documents` changed documents as they are; `named`: the first 50), each with when (`at`), who (`by`) and `reason`. A finding stays until the owner accepts it on the page. You can't, and you never suggest it to make the finding go away. Say what was found in these words, never fraud or tampering, and never guess who did it: a program or a repair does this too. Until the owner has decided: don't post, cancel or correct a document named here, and put no backup in place. `notProven`: what no check shows; say it with every result, also with one that found nothing.",
  input: s.object({}),
  async run({ fyo }) {
    const {
      seen: _,
      needs: _needs,
      space: _space,
      ...page
    } = await booksCheckPage(fyo);
    return {
      say: inWords(page),
      ...page,
      notProven: notProven(!!page.documentsSince),
    };
  },
};

type Page = Omit<
  Awaited<ReturnType<typeof booksCheckPage>>,
  'seen' | 'needs' | 'space'
>;
const BASICS = ', account, tax rate, customer, supplier or setting';
const day = (at: string | null) => (at ?? '').slice(0, 10);

function inWords(p: Page): string {
  const ends = p.end.findings;
  const isElse = p.other.some((o) => !ends.some((e) => e.kind === o));
  const found = [
    ...ends.map((e) => endWords(e, ends)),
    ...(p.count
      ? [`${manyChanged(p)} outside Pacioli.`]
      : isElse
      ? ['Something was changed in the company file outside Pacioli (`other`).']
      : []),
    ...(p.count || p.other.length
      ? ['Tell the owner before you go on with these books.']
      : []),
  ].join(' ');
  if (p.state === 'never' && found)
    return `${found} The record is off in this file: what else was changed outside Pacioli isn't known.`;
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
  const rows = `No ledger or stock row was changed outside Pacioli between ${day(
    p.since
  )} and ${day(p.checkedAt)}`;
  const documents = !p.documentsSince
    ? ". Whether an invoice, a bill, an entry, an account, a tax rate or a customer itself was changed isn't known: only ledger and stock rows are recorded"
    : p.documentsSince === p.since
    ? `, and no document${BASICS}`
    : `, and no document${BASICS} since ${day(p.documentsSince)}`;
  return `${rows}${documents}. This is as far as the check can see (\`notProven\`).`;
}
