/**
 * Issues 263 and 279 (task wo1): synthetic companies that keep VAT held until
 * payment, with their payments, refunds and VAT books, for the specs of both.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import type { Fyo } from 'fyo';
import { VAT_MOVES_NOT_PAID } from 'agent-tools/books/correctedTax';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { allowAllPostingGateForTests, getTestFyo } from 'tests/helpers';
import { postingWriteOffsTheOldWay } from 'tests/oldWriteOff';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;
export type Way = 'old' | 'new';
const TOKEN = 'test-approver-token-write-off-tax-books-263';
const opened: Fyo[] = [];
/** Closes every company a spec opened. */
export async function closeAll() {
  // Emptied too: another spec in the same process shares this file.
  for (const f of opened.splice(0)) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
}

export interface Co {
  fyo: Fyo;
  acc: (code: string) => string;
  pay: (o: {
    way: Way;
    out?: boolean;
    date: string;
    net: number;
    off: number;
    held?: boolean;
  }) => Promise<string>;
  /** Returns all (or `part`) of a payment's invoice; its money goes back. */
  refund: (o: {
    of: string;
    date: string;
    part?: number;
    off?: number;
    way?: Way;
  }) => Promise<string>;
  /** The same at the till: opened, returned, closed, approved, posted. */
  tillRefund: (o: { of: string; quantity: number }) => Promise<void>;
  /** Posts a journal entry: [account code or name, debit, credit, party]. */
  journal: (
    date: string,
    lines: [string, number, number, string?][]
  ) => Promise<string>;
  book: (id: string, from: string, to: string) => Promise<Any>;
}

/** The file is updated with issue 279 now: what is posted until here is before. */
export async function updatedNow(fyo: Fyo, at = new Date()) {
  await fyo.db.update('PatchRun', {
    name: VAT_MOVES_NOT_PAID,
    created: at,
  } as Any);
  // Anything posted next is after it, to the millisecond.
  await new Promise((r) => setTimeout(r, 5));
}

export async function settings(fyo: Fyo, body: Any) {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'owner',
        approverKind: 'human',
        reason: 'issue 263',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
}

export async function company(
  organizationType: string,
  from: string,
  to: string,
  group?: [string, string],
  writeOffCode = '6422',
  /** Where VAT is held until payment: output, input. */
  heldUnder: [string, string] = ['33311', '1331']
): Promise<Co> {
  // The till posts through the real gate; the other documents here don't.
  const gate = { real: false };
  const fyo = getTestFyo({
    postingGate: {
      ...approvalsPostingGate,
      check: (...of) =>
        (gate.real ? approvalsPostingGate : allowAllPostingGateForTests).check(
          ...of
        ),
    },
  });
  opened.push(fyo);
  // Set here, not once for the file: closeAll takes it back.
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: `Sample ${organizationType} (synthetic)`,
      bankName: 'Sample Bank',
      country: 'Vietnam',
      currency: 'VND',
      organizationType,
      fiscalYearStart: from,
      fiscalYearEnd: to,
    } as NewCompanyOptions),
    fyo
  );
  if (group)
    await settings(fyo, {
      microTaxGroup: { vat: group[0], cit: group[1], effectiveFrom: from },
    });
  // Held and due VAT both under 33311, as a company that keeps it there.
  const held = await createSubAccount(fyo, {
    parent: heldUnder[0],
    code: `${heldUnder[0]}-01`,
    name: 'Held until paid (synthetic)',
  });
  const due = await createSubAccount(fyo, {
    parent: '33311',
    code: '33311-02',
    name: 'Due (synthetic)',
  });
  const heldIn = await createSubAccount(fyo, {
    parent: heldUnder[1],
    code: `${heldUnder[1]}-01`,
    name: 'Input held until paid (synthetic)',
  });
  const dueIn = await createSubAccount(fyo, {
    parent: '1331',
    code: '1331-02',
    name: 'Input deductible (synthetic)',
  });
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup', 'parentAccount'],
    orderBy: 'accountNumber',
    order: 'asc',
  })) as Any[];
  const acc = (code: string) => {
    let r = rows.find((x) => x.accountNumber === code);
    while (r?.isGroup) r = rows.find((x) => x.parentAccount === r.name);
    if (!r) throw new Error(`no account ${code}`);
    return r.name as string;
  };
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ writeOffAccount: acc(writeOffCode) } as Any);
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held 10',
      details: [{ account: held.name, payment_account: due.name, rate: 10 }],
    } as Any)
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held in 10',
      details: [
        { account: heldIn.name, payment_account: dueIn.name, rate: 10 },
      ],
    } as Any)
    .sync();
  for (const [name, role, code] of [
    ['Cust', 'Customer', '131'],
    ['Supp', 'Supplier', '331'],
  ])
    await fyo.doc
      .getNewDoc('Party', { name, role, defaultAccount: acc(code) })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(1),
      incomeAccount: acc('5113'),
      expenseAccount: acc('6422'),
      ...(organizationType === 'household' ? { businessLine: 'services' } : {}),
    } as Any)
    .sync();
  return {
    fyo,
    acc,
    pay: async (o) => {
      const inv = fyo.doc.getNewDoc(
        o.out ? 'PurchaseInvoice' : 'SalesInvoice',
        {
          party: o.out ? 'Supp' : 'Cust',
          date: new Date(o.date),
          items: [
            {
              item: 'Thing',
              // Two, so half can come back.
              quantity: 2,
              rate: fyo.pesa(o.net / 2),
              ...(o.held ? { tax: o.out ? 'Held in 10' : 'Held 10' } : {}),
            },
          ],
        }
      ) as Invoice;
      await inv.runFormulas();
      await inv.sync();
      await inv.submit();
      const p = inv.getPayment() as Payment;
      await p.set('date', new Date(o.date));
      await p.set('paymentMethod', 'Cash');
      await p.set(o.out ? 'account' : 'paymentAccount', acc('1111'));
      await p.set('writeoff', fyo.pesa(o.off));
      await p.sync();
      if (o.way === 'old') await postingWriteOffsTheOldWay(() => p.submit());
      else await p.submit();
      return p.name!;
    },
    refund: async (o) => {
      const paid = (await fyo.doc.getDoc('Payment', o.of)) as Payment;
      const { referenceType, referenceName } = paid.for![0];
      const inv = (await fyo.doc.getDoc(
        referenceType as string,
        referenceName
      )) as Invoice;
      const note = (await inv.getReturnDoc()) as Invoice;
      await note.set('date', new Date(o.date));
      await note.set('returnReason', 'Returned (synthetic)');
      if (o.part) await note.items![0].set('quantity', -o.part);
      await note.sync();
      await note.submit();
      const p = note.getPayment() as Payment;
      const sale = referenceType === 'SalesInvoice';
      await p.set('date', new Date(o.date));
      await p.set('paymentMethod', 'Cash');
      await p.set(sale ? 'account' : 'paymentAccount', acc('1111'));
      if (o.off) await p.set('writeoff', fyo.pesa(o.off));
      await p.sync();
      if (o.way === 'old') await postingWriteOffsTheOldWay(() => p.submit());
      else await p.submit();
      return p.name!;
    },
    tillRefund: async (o) => {
      const paid = (await fyo.doc.getDoc('Payment', o.of)) as Payment;
      const context = { getFyo: () => fyo };
      const headers = { authorization: `Bearer ${TOKEN}` };
      const answer = (r: { status: number; payload: Any }) => {
        if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
        return r.payload;
      };
      let n = 0;
      const till = async (parts: string[], body: Any) =>
        answer(
          (await handleTillRequest(
            {
              method: 'POST',
              parts,
              body: { idempotencyKey: `till-279-${o.of}-${++n}`, ...body },
              headers,
            } as Any,
            context
          )) as Any
        );
      const session = (
        await till([], {
          openedBy: 'Mai',
          openingCount: [{ denomination: '500000', count: 1 }],
        })
      ).session.name as string;
      await till([session, 'returns'], {
        draftedBy: 'Mai',
        returnAgainst: paid.for![0].referenceName,
        lines: [{ item: 'Thing', quantity: o.quantity }],
        refundMethod: 'Cash',
      });
      const { batch } = await till([session, 'close'], {
        closingCount: [{ denomination: '10000', count: 39 }],
        closedBy: 'Mai',
      });
      const approvals = async (action: string, body: Any) =>
        answer(
          (await handleApprovalsRequest(
            { method: 'POST', id: batch.id, action, body, headers } as Any,
            context
          )) as Any
        );
      await approvals('decide', {
        decision: 'approve',
        approverId: 'Mai',
        approverKind: 'human',
        reason: 'counted',
      });
      gate.real = true;
      const posted = await approvals('post', { postedBy: 'Mai' });
      gate.real = false;
      // It answers 200 when it stops halfway: the return posted, not its refund.
      if (!posted.result.complete) throw new Error(JSON.stringify(posted));
    },
    journal: async (date, lines) => {
      const je = fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: new Date(date),
        accounts: lines.map(([code, debit, credit, party]) => ({
          account: rows.some((r) => r.accountNumber === code)
            ? acc(code)
            : code,
          debit: fyo.pesa(debit),
          credit: fyo.pesa(credit),
          ...(party ? { party } : {}),
        })),
      } as Any);
      await je.sync();
      await je.submit();
      return je.name!;
    },
    book: async (id, fromDate, toDate) =>
      (
        await invokeAgentTool(fyo, 'get_accounting_book', {
          book: id,
          fromDate,
          toDate,
        })
      ).result as Any,
  };
}

export const FROM = '2026-07-01';
export const TO = '2027-06-30';
/** A book's totals; a section's own total by its number or letter ("d)"). */
export const fixed = (b: Any, col: string) =>
  Object.fromEntries(
    b.sections.flatMap((s: Any) =>
      s.rows
        .filter((r: Any) => r.kind !== 'entry' && r.cells[col])
        .map((r: Any) => [
          [
            r.kind,
            ...(r.tax ? [r.tax] : []),
            ...(/^(\S+[.)]) /.exec(s.heading ?? '')?.slice(1) ?? []),
          ].join(' '),
          r.cells[col],
        ])
    )
  );
/** The lines under a VAT book: what it showed before the file's update. */
export const under = (b: Any) =>
  b.sections.flatMap((s: Any) =>
    (s.correctedTax ?? []).map((x: Any) => [x.kind, x.amount])
  );
export const tied = (b: Any) => b.checks.every((c: Any) => c.ties);
