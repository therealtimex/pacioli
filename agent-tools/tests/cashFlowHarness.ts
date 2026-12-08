/**
 * The cash flow specs' harness (testCashFlowForeign, testCashFlowRealised):
 * an agent's reads and writes, posting through an approved batch, journal
 * entries and revaluations, and `tieOut`, which checks a cash flow against
 * the raw ledger period by period. Moved here unchanged from
 * testCashFlowForeign.spec.ts (#78), with tieOut's realised check added.
 */
import { Fyo } from 'fyo';
import { rateString } from 'models/baseModels/Invoice/foreignInvoice';
import { currencyDecimals } from 'models/baseModels/JournalEntry/foreignCurrency';
import test from 'tape';
import { roundHalfAwayFromZero } from 'utils/currency';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { ledgerDateToISO, moneyToString } from '../money';

export const APPROVER_TOKEN = 'test-approver-token-cashflow-fx-0123456';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export function harness(fyo: Fyo, prefix: string) {
  const who = { agentId: 'cf-fx-agent', reason: 'cash flow fx test' };
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError)
        err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const post = async (documents: { schemaName: string; name: string }[]) => {
    const req = await write('request_batch_approval', { documents });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== documents.length)
      throw new Error(JSON.stringify(out).slice(0, 600));
  };
  const je = async (date: string, ref: string, lines: Any[]) => {
    const name = (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name }]);
    return name;
  };
  const revalue = async (input: Record<string, unknown>) => {
    const out = await write('create_draft_revaluation', input);
    await post([{ schemaName: 'JournalEntry', name: out.journalEntry.name }]);
    return out;
  };
  const m = (v: string | number) => fyo.pesa(String(v));
  const s = (v: Any) => moneyToString(v);

  /**
   * Every check on a cash flow against the raw ledger, period by period:
   * each non-cash balance-sheet account's credit − debit lands on its lines
   * in full, its part on unrealisedExchange is the revaluation entries'
   * rows on it, lines are their accounts, operating adds up, reconciles.
   * #78: an investing or financing account's part on realisedExchange is
   * minus the exchange difference its lines realised, recomputed here from
   * the journal entry lines (the transaction-rate amount against the amount
   * posted), for each live entry whose lines' differences make up its
   * generated exchange-difference line, or 0 when it has none: every live
   * entry is read, not only those with a generated line (verifier-2 r96).
   * Lead r98: a cash account's own realised difference is on
   * realisedExchangeOnCash (negated) and in the exchange effect, which is
   * the revaluation rows on cash plus those differences.
   * #85: an opening entry (entryType Opening Entry) dated a period's first
   * day is no movement of it: its rows are left out of the period here, and
   * openingCash is checked as the cash rows before the first day plus those.
   * Lead r111/r112: only one where the books start (dated the earliest
   * live row's date), wherever it falls in a period; one after earlier rows
   * is a movement. Its cash, after the range's first day, is checked as
   * openingBalances;
   * each period and the total must read openingCash + openingBalances +
   * netChange = closingCash.
   */
  async function tieOut(t: test.Test, cf: Any, tag: string) {
    const raw = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: { reverted: false },
    })) as Any[];
    const reval = new Set(
      (
        (await fyo.db.getAllRaw('JournalEntry', {
          fields: ['name'],
          filters: { entryType: 'Exchange Rate Revaluation' },
        })) as Any[]
      ).map((r) => r.name as string)
    );
    const opening = new Set(
      (
        (await fyo.db.getAllRaw('JournalEntry', {
          fields: ['name'],
          filters: { entryType: 'Opening Entry' },
        })) as Any[]
      ).map((r) => r.name as string)
    );
    // Lead r111: the opening entries where the books start.
    const firstDay = raw
      .map((r) => ledgerDateToISO(r.date)!)
      .reduce((a, d) => (a === '' || d < a ? d : a), '');
    const starts = new Set(
      raw
        .filter(
          (r) =>
            r.referenceType === 'JournalEntry' &&
            opening.has(r.referenceName) &&
            ledgerDateToISO(r.date) === firstDay
        )
        .map((r) => r.referenceName as string)
    );
    // Lead r112 (option B): only an opening entry where the books start
    // opens a period; one after earlier rows is a movement.
    const opensIn = (entry: string, day: string, from: string, to: string) =>
      opening.has(entry) && day >= from && day <= to && starts.has(entry);
    const opens = (r: Any, from: string, to = from) =>
      r.referenceType === 'JournalEntry' &&
      opensIn(r.referenceName, ledgerDateToISO(r.date)!, from, to);
    const roots = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'rootType'],
        })) as Any[]
      ).map((a) => [a.name, a.rootType])
    );
    const cash = new Set(cf.basis.cashAccounts as string[]);
    const sectionOf = new Map(
      (cf.basis.accounts as Any[]).map((a) => [a.account, a.section])
    );
    // #78: each live entry's realised differences on investing and
    // financing accounts (gain positive), by date.
    const liveJE = new Map<string, string>();
    for (const r of raw)
      if (r.referenceType === 'JournalEntry')
        liveJE.set(r.referenceName, ledgerDateToISO(r.date)!);
    const jeLines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: [
        'parent',
        'account',
        'debit',
        'credit',
        'foreignDebit',
        'foreignCredit',
        'exchangeRate',
        'transactionAmount',
        'currency',
        'fxAdjustment',
        'isExchangeDifference',
      ],
    })) as Any[];
    const base = currencyDecimals(cf.currency);
    const byEntry = new Map<string, Any[]>();
    for (const l of jeLines) {
      if (!liveJE.has(l.parent) || reval.has(l.parent)) continue;
      byEntry.set(l.parent, [...(byEntry.get(l.parent) ?? []), l]);
    }
    const realised: {
      entry: string;
      date: string;
      account: string;
      amount: Any;
    }[] = [];
    // lead r98: the same on cash accounts (gain positive), for the exchange
    // effect.
    const realisedCash: { entry: string; date: string; amount: Any }[] = [];
    for (const [entry, ls] of byEntry) {
      let generated = m(0);
      let sum = m(0);
      const parts: { account: string; amount: Any }[] = [];
      const cashParts: Any[] = [];
      for (const l of ls) {
        if (l.isExchangeDifference) {
          generated = generated.add(m(l.credit ?? 0)).sub(m(l.debit ?? 0));
          continue;
        }
        const fd = Number(l.foreignDebit ?? 0);
        const fc = Number(l.foreignCredit ?? 0);
        if (!l.currency || l.fxAdjustment || fd > 0 === fc > 0) continue;
        const credit = fc > 0;
        const foreign = roundHalfAwayFromZero(
          m(credit ? fc : fd),
          currencyDecimals(l.currency)
        );
        const rate = Number(l.exchangeRate ?? 0);
        const atRate = roundHalfAwayFromZero(
          rate > 0
            ? foreign.mul(rateString(rate))
            : m(l.transactionAmount ?? 0),
          base
        );
        const posted = m((credit ? l.credit : l.debit) ?? 0);
        const amount = credit ? atRate.sub(posted) : posted.sub(atRate);
        sum = sum.add(amount);
        const section = sectionOf.get(l.account);
        if (section === 'investing' || section === 'financing')
          parts.push({ account: l.account, amount });
        if (cash.has(l.account)) cashParts.push(amount);
      }
      if (!sum.eq(generated)) continue;
      for (const x of parts)
        realised.push({ entry, date: liveJE.get(entry)!, ...x });
      for (const amount of cashParts)
        realisedCash.push({ entry, date: liveJE.get(entry)!, amount });
    }
    const onLine = new Set(
      (cf.basis.accounts as Any[])
        .filter(
          (a) => a.section === 'operating' && a.line === 'unrealisedExchange'
        )
        .map((a) => a.account as string)
    );
    const sections: [string, Any[]][] = [
      [
        'operating',
        [...cf.operating.adjustments, ...cf.operating.workingCapital],
      ],
      ['investing', cf.investing.lines],
      ['financing', cf.financing.lines],
    ];
    const wrong: unknown[] = [];
    let n = 0;
    cf.periods.forEach((p: Any, i: number) => {
      const from = p.fromDate as string;
      const to = p.toDate as string;
      const want = new Map<string, Any>();
      const wantFx = new Map<string, Any>();
      const wantRe = new Map<string, Any>();
      for (const x of realised) {
        if (x.date < from || x.date > to) continue;
        if (opensIn(x.entry, x.date, from, to)) continue;
        wantRe.set(x.account, (wantRe.get(x.account) ?? m(0)).sub(x.amount));
      }
      // lead r98: the exchange effect is the revaluation rows on cash plus
      // cash's own realised differences; the latter come out of operating
      // on realisedExchangeOnCash.
      let onCash = m(0);
      for (const x of realisedCash)
        if (
          x.date >= from &&
          x.date <= to &&
          !opensIn(x.entry, x.date, from, to)
        )
          onCash = onCash.add(x.amount);
      // #85: the opening cash from the raw rows; lead r111: an opening's
      // cash on the range's first day is opening cash, elsewhere opening
      // balances brought in.
      let openCash = m(0);
      let brought = m(0);
      for (const r of raw) {
        if (!cash.has(r.account)) continue;
        const day = ledgerDateToISO(r.date)!;
        const dc = m(r.debit ?? 0).sub(r.credit ?? 0);
        if (day < from || (i === 0 && opens(r, from)))
          openCash = openCash.add(dc);
        else if (opens(r, from, to)) brought = brought.add(dc);
      }
      n += 3;
      if (cf.openingCash.amounts[i] !== s(openCash))
        wrong.push({
          tag,
          from,
          openingCash: cf.openingCash.amounts[i],
          ledger: s(openCash),
        });
      if (cf.openingBalances.amounts[i] !== s(brought))
        wrong.push({
          tag,
          from,
          openingBalances: cf.openingBalances.amounts[i],
          ledger: s(brought),
        });
      const ends = m(cf.openingCash.amounts[i])
        .add(cf.openingBalances.amounts[i])
        .add(cf.netChange.amounts[i]);
      if (s(ends) !== cf.closingCash.amounts[i])
        wrong.push({
          tag,
          from,
          ties: s(ends),
          closingCash: cf.closingCash.amounts[i],
        });
      let revalCash = m(0);
      for (const r of raw) {
        const day = ledgerDateToISO(r.date)!;
        if (day < from || day > to || opens(r, from, to)) continue;
        if (cash.has(r.account) && reval.has(r.referenceName))
          revalCash = revalCash.add(m(r.debit ?? 0).sub(r.credit ?? 0));
      }
      n += 2;
      const cashLine = [...cf.operating.adjustments].find(
        (l: Any) => l.line === 'realisedExchangeOnCash'
      );
      if (s(cashLine ? m(cashLine.amounts[i]) : m(0)) !== s(onCash.neg()))
        wrong.push({
          tag,
          from,
          realisedOnCash: cashLine?.amounts[i] ?? null,
          ledger: s(onCash.neg()),
        });
      if (cf.exchangeEffect.amounts[i] !== s(revalCash.add(onCash)))
        wrong.push({
          tag,
          from,
          exchangeEffect: cf.exchangeEffect.amounts[i],
          ledger: s(revalCash.add(onCash)),
        });
      for (const r of raw) {
        const day = ledgerDateToISO(r.date)!;
        if (day < from || day > to || opens(r, from, to)) continue;
        if (cash.has(r.account)) continue;
        if (['Income', 'Expense'].includes(roots.get(r.account))) continue;
        const cd = m(r.credit ?? 0).sub(r.debit ?? 0);
        want.set(r.account, (want.get(r.account) ?? m(0)).add(cd));
        if (
          r.referenceType === 'JournalEntry' &&
          reval.has(r.referenceName) &&
          !onLine.has(r.account)
        )
          wantFx.set(r.account, (wantFx.get(r.account) ?? m(0)).add(cd));
      }
      const got = new Map<string, Any>();
      const gotFx = new Map<string, Any>();
      const gotRe = new Map<string, Any>();
      for (const [sec, lines] of sections)
        for (const l of lines) {
          n++;
          const sum = (l.accounts as Any[]).reduce(
            (x, a) => x.add(a.amounts[i]),
            m(0)
          );
          const expected = [
            'unrealisedExchangeOnCash',
            'realisedExchangeOnCash',
          ].includes(l.line)
            ? '0.00'
            : l.amounts[i];
          if (s(sum) !== expected)
            wrong.push({ tag, from, line: `${sec}/${l.line}`, sum: s(sum) });
          for (const a of l.accounts) {
            const v = m(a.amounts[i]);
            got.set(a.account, (got.get(a.account) ?? m(0)).add(v));
            if (l.line === 'unrealisedExchange' && !onLine.has(a.account))
              gotFx.set(a.account, (gotFx.get(a.account) ?? m(0)).add(v));
            if (l.line === 'realisedExchange')
              gotRe.set(a.account, (gotRe.get(a.account) ?? m(0)).add(v));
          }
        }
      for (const a of cf.unclassified.accounts)
        got.set(a.account, (got.get(a.account) ?? m(0)).add(a.amounts[i]));
      for (const [w, g, what] of [
        [want, got, 'movement'],
        [wantFx, gotFx, 'revaluation'],
        [wantRe, gotRe, 'realised'],
      ] as const) {
        for (const acc of new Set([...w.keys(), ...g.keys()])) {
          n++;
          const a = s(w.get(acc) ?? m(0));
          const b = s(g.get(acc) ?? m(0));
          if (a !== b) wrong.push({ tag, from, acc, what, ledger: a, cf: b });
        }
      }
      const lineSum = (ls: Any[]) =>
        ls.reduce((x: Any, l: Any) => x.add(l.amounts[i]), m(0));
      n++;
      const op = m(cf.operating.netProfit.amounts[i])
        .add(lineSum(cf.operating.adjustments))
        .add(lineSum(cf.operating.workingCapital));
      if (s(op) !== cf.operating.total.amounts[i])
        wrong.push({ tag, from, operating: s(op) });
    });
    // Lead r111 (#85 S2): the total column ties out too.
    n++;
    const total = m(cf.openingCash.total)
      .add(cf.openingBalances.total)
      .add(cf.netChange.total);
    if (s(total) !== cf.closingCash.total)
      wrong.push({ tag, total: s(total), closingCash: cf.closingCash.total });
    t.deepEqual(
      wrong,
      [],
      `${tag}: ${n} checks over ${cf.periods.length} period(s): every non-cash movement on its lines in full, the revaluation part on unrealisedExchange, the realised part on realisedExchange, cash's own realised part on realisedExchangeOnCash and the exchange effect, the opening cash (an opening entry on the range's first day in it) and the opening balances brought in, each period and the total tying out, lines = accounts, operating adds up`
    );
    t.ok(cf.reconciles, `${tag}: reconciles`);
    // Lead r112: the tie-out per column, as the page shows it.
    const all = (ps: unknown[]) => ({
      amounts: ps.map(() => true),
      total: true,
    });
    t.deepEqual(
      cf.tiesOut,
      {
        ...all(cf.periods),
        ...(cf.comparative ? { comparative: all(cf.comparative.periods) } : {}),
      },
      `${tag}: tiesOut per column and the Total(s)`
    );
  }

  return { read, write, post, je, revalue, m, s, tieOut };
}

export const line = (cf: Any, section: string, key: string) => {
  const lines =
    section === 'operating'
      ? [...cf.operating.adjustments, ...cf.operating.workingCapital]
      : cf[section].lines;
  return (lines as Any[]).find((l) => l.line === key) ?? null;
};
export const rows = (l: Any) =>
  l ? (l.accounts as Any[]).map((a) => [a.account, a.total]) : null;
