/**
 * Pacioli (Spike 05 / WP1.2): repair of payments whose write-off was posted
 * the upstream way (models/baseModels/Payment/writeOff.ts).
 *
 * Upstream posted a receipt's write-off as Dr party account / Cr write-off
 * account, where it is Cr cash / Dr write-off; a payment out mirrored it. The
 * payment's other rows (Dr paymentAccount, Cr account, by `amount`) were
 * right. So an old payment has exactly four rows, and two of them are wrong:
 *
 *   cash = paymentAccount: Dr P wo → Cr C wo;   Cr W wo → Dr W wo
 *   cash = account:        Cr P wo → Dr C wo;   Dr W wo → Cr W wo
 *
 * (C the cash account, P the party's account, W the write-off account, wo the
 * write-off). Every amount stays; the repair moves one row to the cash
 * account and turns two rows to the other side. A cancelled payment's
 * reversal rows are turned the same way, so it still nets to zero.
 *
 * Only that exact shape is repaired. A payment whose rows are already the
 * fixed posting is left as it is (a second run changes nothing), and so is
 * one posted since issue 263, whose cash row is the money that moved (one
 * row, or none when all of it was written off), with VAT rows beside them or
 * not. Any other shape (upstream's with tax rows, a write-off account equal to the cash or party account,
 * edited rows), and a payment whose references exceed its amount (upstream
 * allowed up to amount + write-off), is reported in `notRepaired` and not
 * touched.
 *
 * The repair runs only with a backup taken first (`backupPath`, named in
 * every record), through `runLedgerMigration` (one `LedgerEntryChanged`
 * AuditRecord per row, before and after), and only if the books balance
 * afterwards: the result is checked before anything is written, and again
 * after; if the second check fails, every row is put back (also audited) and
 * the repair is refused. The parties' stored outstanding amounts are then
 * refreshed. File handling (the backup copy, running at open) is the
 * server's (server/writeOffRepairOnOpen.ts): models are bundled without `fs`.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { writeOffCashSide } from 'models/baseModels/Payment/writeOff';
import type { Party } from 'models/baseModels/Party/Party';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { runLedgerMigration } from './ledgerGuard';

export const WRITE_OFF_REPAIR = 'repair-writeoff-posting';

export class WriteOffRepairError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'WriteOffRepairError';
  }
}

type Side = 'debit' | 'credit';

interface Row {
  name: string;
  account: string;
  debit: Money;
  credit: Money;
  reverted: boolean;
  reverts: string | null;
}

export interface WriteOffRowChange {
  payment: string;
  row: string;
  before: { account: string; debit: string; credit: string };
  after: { account: string; debit: string; credit: string };
}

export interface WriteOffRepairPlan {
  /** Payments to repair, with whether each is cancelled. */
  repaired: { name: string; party: string; cancelled: boolean }[];
  changes: WriteOffRowChange[];
  notRepaired: { name: string; reason: string }[];
}

export interface WriteOffRepairResult extends WriteOffRepairPlan {
  /** The ledger migration's run id; null when there was nothing to repair. */
  run: string | null;
  backupPath: string | null;
}

const other = (side: Side): Side => (side === 'debit' ? 'credit' : 'debit');

function sideOf(row: Row): { side: Side; amount: Money } | null {
  if (row.debit.isZero() === row.credit.isZero()) {
    return null;
  }

  return row.debit.isZero()
    ? { side: 'credit', amount: row.credit }
    : { side: 'debit', amount: row.debit };
}

/** Finds the plan. Reads only. */
export async function planWriteOffRepair(
  fyo: Fyo
): Promise<WriteOffRepairPlan> {
  const plan: WriteOffRepairPlan = {
    repaired: [],
    changes: [],
    notRepaired: [],
  };
  const payments = (
    (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: [
        'name',
        'party',
        'paymentType',
        'account',
        'paymentAccount',
        'amount',
        'writeoff',
        'roundOff',
        'cancelled',
      ],
      filters: { submitted: true },
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).filter((p) => !fyo.pesa((p.writeoff ?? 0) as string).isZero());

  for (const p of payments) {
    const name = p.name as string;
    const result = await planPayment(fyo, p);
    if (typeof result === 'string') {
      plan.notRepaired.push({ name, reason: result });
    } else if (result.length) {
      plan.repaired.push({
        name,
        party: p.party as string,
        cancelled: !!p.cancelled,
      });
      plan.changes.push(...result);
    }
  }

  return plan;
}

/**
 * Rows that are already right, tax rows beside them or not: the party's
 * account has the whole amount once, another account the write-off, and the
 * cash account either the money that moved and nothing else (since issue
 * 263; no row when nothing moved), or the whole amount and the write-off
 * back out of it (WP1.2's posting until then).
 */
function alreadyRight(
  rows: Row[],
  p: {
    C: string;
    P: string;
    cashSide: Side;
    amount: Money;
    /** Off the party's account: `amount`, less its rounding (issue 420). */
    settled: Money;
    wo: Money;
  }
): boolean {
  const has = (account: string, expected: [Side, Money][]) => {
    const on = rows.filter((r) => r.account === account).map(sideOf);
    const want = expected.filter(([, value]) => !value.isZero());
    return (
      on.length === want.length &&
      want.every(([side, value]) =>
        on.some((s) => s?.side === side && s.amount.eq(value))
      )
    );
  };
  return (
    has(p.P, [[other(p.cashSide), p.settled]]) &&
    (has(p.C, [[p.cashSide, p.amount.sub(p.wo)]]) ||
      has(p.C, [
        [p.cashSide, p.amount],
        [other(p.cashSide), p.wo],
      ])) &&
    rows.some((r) => {
      const s = sideOf(r);
      return (
        r.account !== p.C &&
        r.account !== p.P &&
        s?.side === p.cashSide &&
        s.amount.eq(p.wo)
      );
    })
  );
}

/** The row changes for one payment, [] if it is right, or why not. */
async function planPayment(
  fyo: Fyo,
  p: Record<string, unknown>
): Promise<WriteOffRowChange[] | string> {
  const name = p.name as string;
  const amount = fyo.pesa((p.amount ?? 0) as string);
  const wo = fyo.pesa((p.writeoff ?? 0) as string);
  const settled = amount.sub(fyo.pesa((p.roundOff ?? 0) as string));

  // Upstream allowed references up to amount + write-off (the write-off on
  // top of the money). The fixed posting moves the party's account by
  // `amount`, so such a payment cannot be made to agree with its invoices
  // by turning rows (core-verify s05 r1 R1): it is reported, not touched.
  const references = (
    (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['amount'],
      filters: { parent: name },
    })) as { amount?: string }[]
  ).reduce((a, r) => a.add(r.amount ?? 0), fyo.pesa(0));
  if (references.gt(settled)) {
    return (
      `its references (${references.round(2)}) exceed its amount ` +
      `(${amount.round(2)}): upstream counted the write-off ` +
      `(${wo.round(2)}) on top of the amount, and no change of rows makes ` +
      `the invoices and the party's account agree; check it by hand`
    );
  }
  const cashField = await writeOffCashSide(fyo, {
    account: p.account as string,
    paymentAccount: p.paymentAccount as string,
    paymentType: p.paymentType as string,
  });
  const C = (
    cashField === 'paymentAccount' ? p.paymentAccount : p.account
  ) as string;
  const P = (
    cashField === 'paymentAccount' ? p.account : p.paymentAccount
  ) as string;
  // The cash side's base row: Dr when cash is paymentAccount, else Cr.
  const cashSide: Side = cashField === 'paymentAccount' ? 'debit' : 'credit';

  const all = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name', 'account', 'debit', 'credit', 'reverted', 'reverts'],
      filters: {
        referenceType: ModelNameEnum.Payment,
        referenceName: name,
      },
    })) as Record<string, unknown>[]
  ).map(
    (r): Row => ({
      name: r.name as string,
      account: r.account as string,
      debit: fyo.pesa((r.debit ?? 0) as string),
      credit: fyo.pesa((r.credit ?? 0) as string),
      reverted: !!r.reverted,
      reverts: (r.reverts as string) || null,
    })
  );
  const originals = all.filter((r) => !r.reverts);
  if (alreadyRight(originals, { C, P, cashSide, amount, settled, wo })) {
    return [];
  }

  const shape = `${originals.length} rows`;
  if (originals.length !== 4) {
    return `its ledger rows (${shape}) are neither the upstream write-off posting nor the fixed one; check it by hand`;
  }

  const find = (account: string, side: Side, value: Money) =>
    originals.filter((r) => {
      const s = sideOf(r);
      return r.account === account && s?.side === side && s.amount.eq(value);
    });
  const base =
    find(C, cashSide, amount).length === 1 &&
    find(P, other(cashSide), amount).length === 1;
  const rest = originals.filter(
    (r) =>
      !(
        r.account === C &&
        sideOf(r)?.side === cashSide &&
        sideOf(r)?.amount.eq(amount)
      ) &&
      !(
        r.account === P &&
        sideOf(r)?.side === other(cashSide) &&
        sideOf(r)?.amount.eq(amount)
      )
  );
  const writeOffRows = rest.filter((r) => r.account !== C && r.account !== P);
  const W = writeOffRows[0]?.account;
  if (!base || rest.length !== 2 || writeOffRows.length !== 1 || !W) {
    return `its ledger rows (${shape}) are neither the upstream write-off posting nor the fixed one; check it by hand`;
  }

  // Fixed: the write-off off the cash side, onto W on the cash side.
  const fixedCash = find(C, other(cashSide), wo);
  const fixedW = find(W, cashSide, wo);
  if (fixedCash.length === 1 && fixedW.length === 1) {
    return [];
  }

  // Upstream: the write-off on the party's account, W on the other side.
  const oldParty = find(P, cashSide, wo);
  const oldW = find(W, other(cashSide), wo);
  if (oldParty.length !== 1 || oldW.length !== 1) {
    return `its ledger rows (${shape}) are neither the upstream write-off posting nor the fixed one; check it by hand`;
  }

  const money = (m: Money) => m.store;
  const zero = fyo.pesa(0);
  const change = (
    row: Row,
    account: string,
    side: Side
  ): WriteOffRowChange => ({
    payment: name,
    row: row.name,
    before: {
      account: row.account,
      debit: money(row.debit),
      credit: money(row.credit),
    },
    after: {
      account,
      debit: money(side === 'debit' ? wo : zero),
      credit: money(side === 'credit' ? wo : zero),
    },
  });

  const changes = [
    change(oldParty[0], C, other(cashSide)),
    change(oldW[0], W, cashSide),
  ];

  // A cancelled payment: each changed row's reversal mirrors it.
  const cancelled = !!p.cancelled;
  if (cancelled) {
    for (const original of [oldParty[0], oldW[0]]) {
      const reversals = all.filter((r) => r.reverts === original.name);
      if (reversals.length !== 1 || !original.reverted) {
        return `it is cancelled, but row ${original.name} has ${reversals.length} reversal rows; check it by hand`;
      }

      const target = original === oldParty[0] ? C : W;
      const side = original === oldParty[0] ? cashSide : other(cashSide);
      changes.push(change(reversals[0], target, side));
    }
  } else if (all.some((r) => r.reverted || r.reverts)) {
    return `it is not cancelled but has reverted rows; check it by hand`;
  }

  return changes;
}

/**
 * Repairs every payment in the plan. Needs `backupPath`, a backup of the
 * company file taken before this call (the caller makes it; it is named in
 * the records). Refused, with nothing written, if the books would not
 * balance afterwards.
 */
export async function repairWriteOffPostings(
  fyo: Fyo,
  input: { by: string; reason: string; backupPath: string | null }
): Promise<WriteOffRepairResult> {
  const plan = await planWriteOffRepair(fyo);
  if (!plan.changes.length) {
    return { ...plan, run: null, backupPath: null };
  }

  const backupPath = (input.backupPath ?? '').trim();
  if (!backupPath) {
    throw new WriteOffRepairError(
      'WRITE_OFF_REPAIR_BACKUP_REQUIRED',
      `${plan.repaired.length} payments have a write-off posted the upstream ` +
        `way. They are repaired only after a backup of the company file; ` +
        `none was given. Nothing was changed.`
    );
  }

  await assertBalancedAfter(fyo, plan, 'planned');
  // All of them or none: the rows, their audit records and the parties'
  // balances. A stop halfway leaves the file as it was, for the next open.
  const run = await withDbTransaction(fyo, async () => {
    const migration = await runLedgerMigration(
      fyo,
      {
        name: WRITE_OFF_REPAIR,
        reason: `${input.reason} (backup: ${backupPath})`,
        by: input.by,
      },
      async (writer) => {
        const write = async (values: WriteOffRowChange['after'], row: string) =>
          await writer.update({
            name: row,
            account: values.account,
            debit: fyo.pesa(values.debit),
            credit: fyo.pesa(values.credit),
          });
        for (const c of plan.changes) {
          await write(c.after, c.row);
        }

        await assertBalancedAfter(fyo, plan, 'written');
      }
    );

    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `${migration.run}#done`,
        run: migration.run,
        source: WRITE_OFF_REPAIR,
        kind: 'RunCompleted',
        backupPath,
        note: JSON.stringify({
          repaired: plan.repaired.map((r) => r.name),
          rowChanges: plan.changes.length,
          notRepaired: plan.notRepaired,
        }),
      })
      .sync();

    for (const party of new Set(plan.repaired.map((r) => r.party))) {
      if (!party) {
        continue;
      }

      const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, party, {
        skipDocumentCache: true,
      })) as Party;
      // Only the balance: saving the party checks all of it, and what an old
      // file holds there (an email of before the checks) would undo the
      // repair at every opening, and the file would never open.
      await fyo.db.update(ModelNameEnum.Party, {
        name: party,
        outstandingAmount: await doc.outstandingAmountNow(),
      });
      fyo.doc.removeFromCache(ModelNameEnum.Party, party);
    }

    return migration.run;
  });

  return { ...plan, run, backupPath };
}

/**
 * Each repaired payment's live rows and the company's rows balance, either
 * as planned (computed, nothing written) or as written (read back).
 */
async function assertBalancedAfter(
  fyo: Fyo,
  plan: WriteOffRepairPlan,
  stage: 'planned' | 'written'
) {
  const changed = new Map(plan.changes.map((c) => [c.row, c.after]));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'name',
      'referenceType',
      'referenceName',
      'debit',
      'credit',
      'reverted',
    ],
  })) as Record<string, unknown>[];
  const repaired = new Set(plan.repaired.map((r) => r.name));
  let debit = fyo.pesa(0);
  let credit = fyo.pesa(0);
  let before = fyo.pesa(0);
  const byPayment = new Map<string, Money>();
  for (const r of rows) {
    const after =
      stage === 'planned' ? changed.get(r.name as string) : undefined;
    const d = fyo.pesa((after?.debit ?? r.debit ?? 0) as string);
    const c = fyo.pesa((after?.credit ?? r.credit ?? 0) as string);
    debit = debit.add(d);
    credit = credit.add(c);
    before = before
      .add((r.debit ?? 0) as string)
      .sub((r.credit ?? 0) as string);
    const payment = r.referenceName as string;
    if (
      r.referenceType === ModelNameEnum.Payment &&
      repaired.has(payment) &&
      !r.reverted
    ) {
      byPayment.set(
        payment,
        (byPayment.get(payment) ?? fyo.pesa(0)).add(d).sub(c)
      );
    }
  }

  for (const [payment, net] of byPayment) {
    if (!net.isZero()) {
      throw new WriteOffRepairError(
        'WRITE_OFF_REPAIR_UNBALANCED',
        `Payment ${payment} would not balance after the write-off repair ` +
          `(debits − credits = ${net.round(2)}). Nothing was changed.`
      );
    }
  }

  if (!debit.eq(credit)) {
    throw new WriteOffRepairError(
      'WRITE_OFF_REPAIR_UNBALANCED',
      `The books would not balance after the write-off repair: total debits ` +
        `${debit.round(2)}, total credits ${credit.round(2)}` +
        `${
          stage === 'planned' && !before.isZero()
            ? ' (they did not balance before it either)'
            : ''
        }. Nothing was changed.`
    );
  }
}
