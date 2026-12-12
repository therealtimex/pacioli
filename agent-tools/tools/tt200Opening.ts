/**
 * Pacioli (#110-4, agent r186): `create_draft_opening_from_tt200`. A
 * company moving from Circular 200/2014 to Circular 99/2025 brings its
 * TT200 trial balance at the end of 2025 and gets a DRAFT opening entry on
 * its Circular 99 chart, through the approval gate like any other draft.
 *
 * The rules, from tools-dev's reading of Circular 99/2025's text
 * (team/tools-dev/sources-wave3.md, §#110):
 * - Art. 29: the balances carry forward as they are (the same account
 *   code). The detail of 111, 112, 113, 121, 153, 154, 156, 211, 212 and 213
 *   is re-cut to the company's needs, so a code the chart doesn't have as a
 *   posting account is mapped by the caller (`accountMap`), never guessed.
 * - Art. 29, reclassified: capital put into a business cooperation contract
 *   the company doesn't account for, in 138 → 2281; upgrade or renovation
 *   work not finished, in 2413 → 2414; dividends and profits payable, in
 *   338 → 332; 441 and 466 → 4118 (Vốn khác).
 * - Art. 30(3): 412 holding the difference from a change of bookkeeping
 *   currency → 4211.
 * - Appendix II's names (verify2 r119 S3-1): 4211 is the profit to the end
 *   of last year and 4212 this year's, so TT200's 4212 at the year end
 *   (the year just ended) opens on 4211.
 * Where the text turns on a fact (which part of 138 is BCC capital, of 2413
 * upgrade work, of 338 dividends, of 412 the currency change), the tool asks
 * (`answers`), never guesses.
 * - 161, 417, 461, 611 and 631 have no Circular 99 account, and the text
 *   says nothing of where they go (Q-110-2, Q-110-3): a balance on any of
 *   them is refused, listed.
 */
import { createHash } from 'crypto';
import { storedOrganizationType } from 'models/organizationType';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { JOURNAL_ENTRY } from '../helpers';
import {
  isAccountCode,
  loadAccountIndex,
  resolveAccountCode,
} from '../imports/accounts';
import { findImportRecord, writeImportRecord } from '../imports/records';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { createDraftJournalEntry, DraftLine } from './imports';
import { liveOpeningWords, otherOpening } from './trialBalanceImports';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

export const TT200_OPENING_SOURCE = 'opening-tt200';
/** Circular 99/2025 Art. 31(1): financial years from 1 January 2026. */
export const TT99_FROM = '2026-01-01';
/** TT200 accounts with no Circular 99 counterpart (sources-wave3 §#110). */
export const TT200_REMOVED = ['161', '417', '461', '611', '631'] as const;
export const TT200_SOURCE_NOTE =
  'Circular 99/2025 Art. 29 and 30(3), as read by tools-dev (team/tools-dev/sources-wave3.md, #110) from the text; Appendix II for the chart.';

const part = (what: string, under: string) =>
  s.object({
    from: s.string({
      max: 20,
      description: `The TT200 account in \`balances\` it is taken from (${under} or one of its sub-accounts).`,
    }),
    amount: s.money({
      positive: true,
      description: `The part of that balance that is ${what}, in the company currency, on the balance's own side.`,
    }),
  });

const input = s.object({
  ...writeFields,
  date: s.date(
    'The opening entry’s date: the first day of the first financial year on Circular 99 (from 2026-01-01, Art. 31(1)), e.g. 2026-01-01 for a TT200 trial balance at 2025-12-31.'
  ),
  balances: s.array(
    s.object({
      account: s.string({
        max: 20,
        description:
          'The TT200 account code (a posting account of the TT200 trial balance, e.g. 1121, 3388, 41111).',
      }),
      debit: s.optional(s.money({ description: 'Its debit balance.' })),
      credit: s.optional(s.money({ description: 'Its credit balance.' })),
      party: s.optional(
        s.string({
          max: 140,
          description:
            'The party (customer or supplier) the balance is held for, by its exact name, when the balance is kept by party.',
        })
      ),
    }),
    {
      min: 1,
      max: 2000,
      description:
        'The TT200 trial balance’s closing balances on the day before `date`: one row per posting account (and party), debit or credit.',
    }
  ),
  answers: s.optional(
    s.object({
      bccCapital: s.optional(
        s.array(
          part(
            'capital put into a business cooperation contract (BCC) the company doesn’t account for (→ 2281, Art. 29)',
            '138'
          ),
          { max: 50 }
        )
      ),
      upgradeWork: s.optional(
        s.money({
          description:
            'The part of 2413’s balance that is upgrade or renovation work not finished (→ 2414, Art. 29); "0" for none.',
        })
      ),
      dividendsPayable: s.optional(
        s.array(part('dividends and profits payable (→ 332, Art. 29)', '338'), {
          max: 50,
        })
      ),
      currencyChange412: s.optional(
        s.money({
          description:
            'The part of 412’s balance that is the difference from a change of bookkeeping currency (→ 4211, Art. 30(3)); "0" for none.',
        })
      ),
    })
  ),
  accountMap: s.optional(
    s.array(
      s.object({
        from: s.string({ max: 20, description: 'The TT200 code.' }),
        to: s.string({
          max: 20,
          description:
            'The posting account in this company’s Circular 99 chart, by code.',
        }),
      }),
      {
        max: 500,
        description:
          'Where a TT200 code goes when this chart has no posting account with that code (Art. 29: the detail of 111, 112, 113, 121, 153, 154, 156, 211, 212 and 213 is the company’s own; also a TT200 leaf that is a group here, e.g. 4111).',
      }
    )
  ),
  dryRun: s.optional(
    s.boolean('Check everything and show the entry, create nothing.')
  ),
});
type Args = InferShape<typeof input.shape>;

interface Row {
  i: number;
  code: string;
  party: string | null;
  /** debit − credit */
  net: Units;
}

interface Move {
  from: string;
  to: string;
  party: string | null;
  amount: Units; // debit − credit, as it lands on `to`
  rule: string;
}

const money = (u: Units) => formatUnits(u, 2);
const u = (v: string | undefined) => (v ? parseUnits(v) ?? ZERO : ZERO);
const under = (code: string, prefix: string) => code.startsWith(prefix);

export const createDraftOpeningFromTt200Tool: WriteTool = {
  name: 'create_draft_opening_from_tt200',
  kind: 'write',
  description:
    'Vietnam (#110): one DRAFT opening journal entry (entry type "Opening Entry") at `date` on this company’s Circular 99/2025 chart (organization type tt99), from its Circular 200/2014 trial balance on the day before (`balances`: TT200 code, debit or credit, optional party). Art. 29: each balance carries forward on the account with the same code, or the account `accountMap` names (the detail of 111, 112, 113, 121, 153, 154, 156, 211, 212 and 213 is the company’s own; a code this chart lacks as a posting account must be mapped, never guessed). Reclassified: 441 and 466 → 4118; 4212 (the year just ended’s profit) → 4211, which Circular 99’s chart names the profit to the end of last year (accountMap overrides); and, as `answers` says, the part of 138 that is BCC capital → 2281 (`bccCapital`), of 2413 that is upgrade work → 2414 (`upgradeWork`), of 338 that is dividends payable → 332 (`dividendsPayable`), of 412 that is a change of bookkeeping currency → 4211 (Art. 30(3), `currencyChange412`). While one of those accounts has a balance and its answer is missing, it asks ("0" or [] for none). A part is taken from one balance row: a 138 or 338 kept by party (3388 by shareholder) is given as one row without parties for these answers. Refused, with every list at once (BUSINESS_RULE_VIOLATION, details.reason TT200_OPENING_NOT_READY): balances on 161, 417, 461, 611 or 631, which have no Circular 99 account (`removed`; the text doesn’t say where they go); answers needed (`questions`); codes with no posting account here (`unmapped`); income or expense balances (`notClosed`: close 2025 first). Also refused: debits ≠ credits; a date before 2026-01-01; a company not on tt99. `moves` lists every reclassification with its rule. Idempotent: the same balances, answers and map at the same date return the same draft; any other opening entry, draft or posted and not cancelled, whatever its date, is CONFLICT (details.reason OPENING_EXISTS, naming it; agent r195). Posts nothing: request_batch_approval (or request_approval), then submit.',
  input,
  async run(ctx, args: Args, call) {
    const { fyo } = ctx;
    if ((await storedOrganizationType(fyo)) !== 'tt99')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        'This company isn’t on Circular 99/2025 (organization type tt99): the move from TT200 opens on the Circular 99 chart. Set the organization type at setup first.',
        { field: 'date', reason: 'TT99_ONLY' }
      );
    if (args.date < TT99_FROM)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.date} is before ${TT99_FROM}: Circular 99/2025 applies to financial years from ${TT99_FROM} (Art. 31(1)).`,
        { field: 'date', reason: 'TT99_NOT_IN_FORCE' }
      );

    // The rows, checked.
    const issues: FieldIssue[] = [];
    const rows: Row[] = [];
    const seen = new Set<string>();
    for (const [i, b] of args.balances.entries()) {
      const code = b.account.trim();
      const path = `balances[${i}]`;
      if (!isAccountCode(code)) {
        issues.push({
          field: `${path}.account`,
          message: `"${code}" is not an account code`,
        });
        continue;
      }
      const key = `${code}\u0000${b.party ?? ''}`;
      if (seen.has(key)) {
        issues.push({
          field: `${path}.account`,
          message: `${code}${b.party ? ` for ${b.party}` : ''} is given twice`,
        });
        continue;
      }
      seen.add(key);
      if (b.party && !(await fyo.db.exists('Party', b.party))) {
        issues.push({
          field: `${path}.party`,
          message: `no party "${b.party}"`,
        });
        continue;
      }
      const net = u(b.debit) - u(b.credit);
      if (net === ZERO) continue;
      rows.push({ i, code, party: b.party ?? null, net });
    }
    if (issues.length) throw validationError(issues);
    if (!rows.length)
      throw validationError([
        { field: 'balances', message: 'no row has a balance' },
      ]);
    const total = rows.reduce((a, r) => a + r.net, ZERO);
    if (total !== ZERO)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `balances: the debits and credits differ by ${money(
          total
        )} (debit − credit); a trial balance’s closing balances add up to zero`,
        { field: 'balances', difference: money(total) }
      );

    const map = new Map<string, string>();
    for (const [i, m] of (args.accountMap ?? []).entries()) {
      if (!rows.some((r) => r.code === m.from))
        issues.push({
          field: `accountMap[${i}].from`,
          message: `${m.from} has no balance in \`balances\``,
        });
      else if (map.has(m.from))
        issues.push({
          field: `accountMap[${i}].from`,
          message: `${m.from} is mapped twice`,
        });
      else map.set(m.from, m.to.trim());
    }
    if (issues.length) throw validationError(issues);

    // Removed accounts (no Circular 99 counterpart).
    const removed = rows
      .filter((r) => TT200_REMOVED.some((p) => under(r.code, p)))
      .map((r) => ({
        account: r.code,
        party: r.party,
        balance: money(r.net),
        side: r.net > ZERO ? 'debit' : 'credit',
      }));

    // The facts Art. 29 / 30(3) turn on.
    const answers = args.answers ?? {};
    const questions: Record<string, unknown>[] = [];
    const family = (prefix: string) =>
      rows.filter((r) => under(r.code, prefix));
    const ask = (
      field: string,
      prefix: string,
      question: string,
      cite: string,
      given: unknown
    ) => {
      const fam = family(prefix);
      if (!fam.length || given !== undefined) return;
      questions.push({
        field: `answers.${field}`,
        accounts: fam.map((r) => ({
          account: r.code,
          party: r.party,
          balance: money(r.net),
        })),
        question,
        cite,
      });
    };
    ask(
      'bccCapital',
      '138',
      'Which part of 138 is capital put into a business cooperation contract that the company doesn’t account for itself? It moves to 2281. Give [] if none.',
      'Circular 99/2025 Art. 29',
      answers.bccCapital
    );
    ask(
      'upgradeWork',
      '2413',
      'Which part of 2413 is upgrade or renovation work not finished? It moves to 2414 (2413 is now periodic repairs and maintenance). Give "0" if none.',
      'Circular 99/2025 Art. 29',
      answers.upgradeWork
    );
    ask(
      'dividendsPayable',
      '338',
      'Which part of 338 is dividends or profits payable? It moves to 332. Give [] if none.',
      'Circular 99/2025 Art. 29',
      answers.dividendsPayable
    );
    ask(
      'currencyChange412',
      '412',
      'Which part of 412 is the difference from a change of bookkeeping currency? It moves to 4211. Give "0" if none.',
      'Circular 99/2025 Art. 30(3)',
      answers.currencyChange412
    );

    // The moves, from what is answered.
    const moves: Move[] = [];
    const left = new Map(rows.map((r) => [r, r.net]));
    const take = (
      field: string,
      prefix: string,
      to: string,
      rule: string,
      from: string | null,
      amount: Units
    ) => {
      if (amount === ZERO) return;
      const fam = family(prefix).filter(
        (r) => from === null || r.code === from
      );
      if (fam.length !== 1) {
        issues.push({
          field,
          message:
            from === null
              ? `${prefix} needs one balance row to take it from; give it as one row`
              : `${from} is not a ${prefix} balance in \`balances\`${
                  fam.length > 1
                    ? ' with one party: give it without parties'
                    : ''
                }`,
        });
        return;
      }
      const r = fam[0];
      const rest = left.get(r)!;
      const signed = rest > ZERO ? amount : -amount;
      if (amount > (rest > ZERO ? rest : -rest)) {
        issues.push({
          field,
          message: `${money(amount)} is more than ${r.code}’s ${money(
            rest > ZERO ? rest : -rest
          )} still to move`,
        });
        return;
      }
      left.set(r, rest - signed);
      moves.push({ from: r.code, to, party: r.party, amount: signed, rule });
    };
    for (const [i, p] of (answers.bccCapital ?? []).entries())
      take(
        `answers.bccCapital[${i}]`,
        '138',
        '2281',
        'Art. 29: 138 BCC capital → 2281',
        p.from.trim(),
        u(p.amount)
      );
    if (answers.upgradeWork !== undefined)
      take(
        'answers.upgradeWork',
        '2413',
        '2414',
        'Art. 29: 2413 upgrade work → 2414',
        null,
        u(answers.upgradeWork)
      );
    for (const [i, p] of (answers.dividendsPayable ?? []).entries())
      take(
        `answers.dividendsPayable[${i}]`,
        '338',
        '332',
        'Art. 29: 338 dividends payable → 332',
        p.from.trim(),
        u(p.amount)
      );
    if (answers.currencyChange412 !== undefined)
      take(
        'answers.currencyChange412',
        '412',
        '4211',
        'Art. 30(3): 412 currency change → 4211',
        null,
        u(answers.currencyChange412)
      );
    if (issues.length) throw validationError(issues);
    // 441 and 466 → 4118, no fact needed.
    for (const r of rows)
      if (under(r.code, '441') || under(r.code, '466')) {
        moves.push({
          from: r.code,
          to: '4118',
          party: r.party,
          amount: left.get(r)!,
          rule: `Art. 29: ${r.code.slice(0, 3)} → 4118`,
        });
        left.set(r, ZERO);
      }
    // verify2 r119 S3-1: TT200's 4212 on 31 December is the year just
    // ended's profit. Circular 99's chart (Appendix II) names 4211 the
    // profit "lũy kế đến cuối năm trước" and 4212 "năm nay", so on the
    // opening day it is 4211's. accountMap overrides.
    for (const r of rows)
      if (under(r.code, '4212') && !map.has(r.code) && left.get(r)) {
        moves.push({
          from: r.code,
          to: '4211',
          party: r.party,
          amount: left.get(r)!,
          rule: 'Appendix II: 4212 (last year’s profit) → 4211, profit to the end of last year',
        });
        left.set(r, ZERO);
      }

    // What is left carries forward (Art. 29), by code or accountMap.
    const index = await loadAccountIndex(fyo);
    const roots = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'rootType'],
        })) as {
          name: string;
          rootType?: string;
        }[]
      ).map((a) => [a.name, a.rootType ?? ''])
    );
    const unmapped: Record<string, unknown>[] = [];
    const notClosed: Record<string, unknown>[] = [];
    const lines = new Map<
      string,
      { account: string; code: string; party: string | null; amount: Units }
    >();
    const place = (
      code: string,
      party: string | null,
      amount: Units,
      from: string,
      via: string
    ) => {
      if (amount === ZERO) return;
      const res = resolveAccountCode(index, code);
      if (!res.ok) {
        unmapped.push({
          account: from,
          to: code,
          via,
          reason: res.reason,
          message: res.message,
        });
        return;
      }
      const root = roots.get(res.account.name);
      if (root === 'Income' || root === 'Expense') {
        notClosed.push({ account: from, balance: money(amount) });
        return;
      }
      const key = `${res.account.name}\u0000${party ?? ''}`;
      const l = lines.get(key) ?? {
        account: res.account.name,
        code,
        party,
        amount: ZERO,
      };
      l.amount += amount;
      lines.set(key, l);
    };
    for (const r of rows) {
      if (TT200_REMOVED.some((p) => under(r.code, p))) continue;
      const mapped = map.get(r.code);
      place(
        mapped ?? r.code,
        r.party,
        left.get(r)!,
        r.code,
        mapped ? 'accountMap' : 'the same code'
      );
    }
    for (const m of moves) place(m.to, m.party, m.amount, m.from, m.rule);

    if (
      removed.length ||
      questions.length ||
      unmapped.length ||
      notClosed.length
    ) {
      const parts: string[] = [];
      if (removed.length)
        parts.push(
          `balances on accounts Circular 99 doesn’t have, and whose destination the text doesn’t give (${removed
            .map((x) => `${String(x.account)} ${String(x.balance)}`)
            .join(
              ', '
            )}): clear them in the TT200 books, or ask an accountant where they go`
        );
      if (questions.length)
        parts.push(
          `answers needed: ${questions.map((q) => String(q.field)).join(', ')}`
        );
      if (unmapped.length)
        parts.push(
          `no posting account here for ${unmapped
            .map((x) => String(x.account))
            .join(', ')}: give accountMap (or create the account)`
        );
      if (notClosed.length)
        parts.push(
          `income or expense balances (${notClosed
            .map((x) => String(x.account))
            .join(', ')}): close 2025 in the TT200 books first`
        );
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The opening can’t be drafted yet: ${parts.join('; ')}.`,
        {
          reason: 'TT200_OPENING_NOT_READY',
          removed,
          questions,
          unmapped,
          notClosed,
        }
      );
    }

    const jeLines: DraftLine[] = [...lines.values()]
      .filter((l) => l.amount !== ZERO)
      .map((l) => ({
        account: l.account,
        amount: l.amount,
        ...(l.party ? { party: l.party } : {}),
      }));

    const canonical = JSON.stringify([
      args.date,
      rows.map((r) => [r.code, r.party, formatUnits(r.net)]),
      answers,
      [...map.entries()],
    ]);
    const sourceKey = `${args.date}#${createHash('sha256')
      .update(canonical)
      .digest('hex')
      .slice(0, 32)}`;
    let name: string | null = null;
    let created = false;
    const record = await findImportRecord(fyo, TT200_OPENING_SOURCE, sourceKey);
    if (record && (await fyo.db.exists(record.schemaName, record.name)))
      name = record.name;
    else {
      const other = await otherOpening(fyo, sourceKey, TT200_OPENING_SOURCE);
      if (other)
        throw new AgentToolError(
          'CONFLICT',
          `${liveOpeningWords(other)}. Nothing was drafted.`,
          {
            reason: 'OPENING_EXISTS',
            document: other.name,
            documentDate: other.date,
          }
        );
      if (!args.dryRun) {
        name = await createDraftJournalEntry(fyo, {
          date: args.date,
          entryType: 'Opening Entry',
          referenceNumber: null,
          referenceDate: null,
          // Task lr1: the remark in the company's language; en1: and its
          // English copy.
          ...remarkPair(fyo, (language) =>
            language === 'en'
              ? 'Opening balances moved from Circular 200/2014 to Circular 99/2025 (Art. 29, 30(3))'
              : REMARK_WORDS.tt200Opening[language]
          ),
          lines: jeLines,
        });
        await writeImportRecord(fyo, {
          source: TT200_OPENING_SOURCE,
          sourceKey,
          schemaName: JOURNAL_ENTRY,
          name,
          agentId: args.agentId,
          key: call.key,
        });
        created = true;
      }
    }
    let draft = false;
    if (name) {
      const row = (await fyo.db.get(JOURNAL_ENTRY, name, [
        'submitted',
        'cancelled',
      ])) as {
        submitted?: unknown;
        cancelled?: unknown;
      };
      draft = !row.submitted && !row.cancelled;
    }
    const debit = jeLines.reduce(
      (a, l) => (l.amount > ZERO ? a + l.amount : a),
      ZERO
    );
    return {
      result: {
        dryRun: Boolean(args.dryRun),
        date: args.date,
        created,
        existing: Boolean(name) && !created,
        document: name,
        debitTotal: money(debit),
        lines: [...lines.values()]
          .filter((l) => l.amount !== ZERO)
          .map((l) => ({
            account: l.code,
            name: l.account,
            party: l.party,
            debit: l.amount > ZERO ? money(l.amount) : '0.00',
            credit: l.amount < ZERO ? money(-l.amount) : '0.00',
          })),
        moves: moves
          .filter((m) => m.amount !== ZERO)
          .map((m) => ({
            from: m.from,
            to: m.to,
            party: m.party,
            amount: money(m.amount > ZERO ? m.amount : -m.amount),
            side: m.amount > ZERO ? 'debit' : 'credit',
            rule: m.rule,
          })),
        mapped: [...map.entries()].map(([from, to]) => ({ from, to })),
        source: TT200_SOURCE_NOTE,
        drafts: name && draft ? [{ schemaName: JOURNAL_ENTRY, name }] : [],
        next:
          name && draft
            ? 'Ask for approval (request_batch_approval or request_approval), then submit.'
            : null,
      },
      reference: name ? { schemaName: JOURNAL_ENTRY, name } : null,
    };
  },
};
