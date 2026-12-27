/**
 * Issue 403: an import with its papers (Vietnam). The declaration says what
 * was imported, the booking which entry put its VAT on 133, the slip that it
 * was paid and when. They post nothing: agent-tools/vat/customs.ts reads them
 * for the VAT return, the purchase list, the tax calendar and month end.
 *
 * A mistake is corrected by cancelling the record and entering it again. The
 * booking is a record of its own, so an entry that is made again needs no new
 * declaration.
 *
 * Here is what no such record may say, whoever enters it. What can change
 * later, such as an entry that is cancelled, is no matter of the record: the
 * reader looks at it each time.
 */
import type { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  accountSideOf,
  IMPORT_VAT_ACCOUNT,
  isUnderCode,
} from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { PapersOf, PapersRead, papersRead } from './customsPapers';

export const CUSTOMS_DECLARATION = 'CustomsDeclaration';
export const CUSTOMS_DECLARATION_LINE = 'CustomsDeclarationLine';
export const CUSTOMS_BOOKING = 'CustomsBooking';
export const CUSTOMS_SLIP = 'CustomsSlip';

const WHOLE = /^\d{1,15}$/;
/** Money of a bill as text: up to four places, as currencies have. */
const SHARE = /^\d{1,15}(\.\d{1,4})?$/;
const text = (v: unknown) => String(v ?? '').trim();
/** A share in ten-thousandths, so that shares add up without rounding. */
const share = (v: unknown): bigint => {
  const [whole, part = ''] = text(v).split('.');
  return BigInt(whole || '0') * 10000n + BigInt(part.padEnd(4, '0'));
};
const refuse = (field: string, why: string) =>
  new ValidationError(`${field}: ${why}`);

/** Whole đồng, or a refusal; an empty text only where that is a statement. */
function checkDong(
  of: Record<string, unknown>,
  fields: Record<string, 'required' | 'optional'>,
  at = ''
) {
  for (const [field, need] of Object.entries(fields)) {
    const v = text(of[field]);
    if (!v && need === 'optional') continue;
    if (!WHOLE.test(v))
      throw refuse(
        `${at}${field}`,
        v
          ? `"${v}" isn't whole đồng: digits only.`
          : 'is missing. Give 0 if there was none.'
      );
  }
}

/** The records of a kind that stand, but for the one that is being checked. */
async function standing(
  fyo: Fyo,
  schemaName: string,
  filters: Record<string, string>,
  but: unknown,
  fields: string[] = ['name']
) {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: [...new Set(['name', ...fields])],
    filters: { ...filters, submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  return rows.filter((r) => r.name !== but);
}

async function theDeclaration(fyo: Fyo, name: unknown, along: Doc[]) {
  const [d] = (await fyo.db.getAllRaw(CUSTOMS_DECLARATION, {
    fields: ['name', 'declarationNo', 'submitted', 'cancelled'],
    filters: { name: text(name) },
  })) as Record<string, unknown>[];
  const goesAlong = isAmong(along, CUSTOMS_DECLARATION, name);
  if (!d || d.cancelled || !(d.submitted || goesAlong))
    throw refuse('declaration', 'it has to be an approved one that stands.');
  const rows = (await fyo.db.getAllRaw(CUSTOMS_DECLARATION_LINE, {
    fields: ['vat'],
    filters: { parent: String(d.name) },
  })) as { vat: unknown }[];
  return {
    number: String(d.declarationNo),
    vat: rows.reduce((n, r) => n + BigInt(text(r.vat) || '0'), 0n),
  };
}

/** A posted entry that stands, with what it moves on 133 and 33312. */
async function theEntry(fyo: Fyo, field: string, name: unknown) {
  const [e] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { name: text(name) },
  })) as Record<string, unknown>[];
  if (!e?.submitted || e.cancelled)
    throw refuse(field, 'it has to be a posted journal entry that stands.');
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'debit', 'credit'],
    filters: { parent: String(e.name) },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const on = { input: false, imports: false };
  for (const l of lines) {
    const debit = Number(l.debit) > 0;
    if (await isUnderCode(fyo, l.account, IMPORT_VAT_ACCOUNT)) {
      if (debit) on.imports = true;
    } else if (debit && (await accountSideOf(fyo, l.account)) === 'purchase')
      on.input = true;
  }
  return on;
}

const isAmong = (along: Doc[], schemaName: string, name: unknown) =>
  along.some((x) => x.schemaName === schemaName && x.name === name);

/**
 * Each has what is approved with it, read with the record itself. Its rules
 * for standing, and for being cancelled, change nothing: so they can be asked
 * before a person decides, with the papers that go before it `along`.
 */
export class CustomsPaper extends Doc {
  papers: PapersRead | null = null;
  async load() {
    await super.load();
    this.papers = await papersRead(
      this.fyo,
      this.schemaName as PapersOf,
      this.getValidDict(false, true)
    );
  }
  async assertCanStand(_along: Doc[] = []): Promise<void> {
    // Each paper has its own rule, or none.
  }
  async assertCanCancel(_along: Doc[] = []): Promise<void> {
    // The same.
  }
  async beforeSubmit() {
    await super.beforeSubmit();
    await this.assertCanStand();
  }
  async beforeCancel() {
    await super.beforeCancel();
    await this.assertCanCancel();
  }
}

export class CustomsDeclaration extends CustomsPaper {
  async validate() {
    await super.validate();
    const number = text(this.declarationNo);
    if (!/^\d{12}$/.test(number))
      throw refuse(
        'declarationNo',
        `"${number}" isn't a declaration's number: it has 12 digits.`
      );
    const rows = (this.rows ?? []) as Doc[];
    if (!rows.length) throw refuse('rows', 'a declaration has goods.');
    for (const [k, row] of rows.entries()) {
      const at = `rows[${k}].`;
      const of = row as unknown as Record<string, unknown>;
      checkDong(
        of,
        {
          customsValue: 'required',
          duty: 'optional',
          otherTaxes: 'optional',
          vat: 'required',
        },
        at
      );
      const given = ['bill', 'billLine', 'billShare'].filter((x) =>
        text(of[x])
      );
      if (given.length && given.length < 3)
        throw refuse(
          `${at}bill`,
          'name the bill, its line and the share of it, or none: then the bill comes later.'
        );
      if (
        given.length &&
        !(SHARE.test(text(of.billShare)) && share(of.billShare))
      )
        throw refuse(
          `${at}billShare`,
          `"${text(of.billShare)}" isn't an amount above 0.`
        );
    }
  }

  async assertCanStand() {
    const { fyo } = this;
    const number = text(this.declarationNo);
    const [other] = await standing(
      fyo,
      CUSTOMS_DECLARATION,
      { declarationNo: number },
      this.name
    );
    if (other)
      throw refuse(
        'declarationNo',
        `${number} is entered already. To correct it, cancel that one first.`
      );
    const asked = new Map<string, bigint>();
    for (const [k, row] of ((this.rows ?? []) as Doc[]).entries()) {
      const line = text(row.billLine);
      if (!line) continue;
      const at = `rows[${k}].`;
      const amount = await this.#lineOf(at, text(row.bill), line);
      if (!asked.has(line))
        asked.set(line, await sharesOf(fyo, line, this.name));
      const sum = (asked.get(line) as bigint) + share(row.billShare);
      asked.set(line, sum);
      if (sum > amount)
        throw refuse(
          `${at}billShare`,
          `the declarations would have more of that line of ${text(
            row.bill
          )} than it has.`
        );
    }
  }

  async assertCanCancel(along: Doc[] = []) {
    for (const [schema, what] of [
      [CUSTOMS_SLIP, 'payment slip'],
      [CUSTOMS_BOOKING, 'booking'],
    ]) {
      const its = (
        await standing(this.fyo, schema, { declaration: text(this.name) }, null)
      ).filter((x) => !isAmong(along, schema, x.name));
      if (its.length)
        throw refuse(
          'declaration',
          `${text(this.declarationNo)} still has a ${what}. Cancel that first.`
        );
    }
  }

  /**
   * What a line of the supplier's bill comes to: quantity by rate, before tax
   * and before a discount, as `billShare` is given.
   */
  async #lineOf(at: string, bill: string, line: string): Promise<bigint> {
    const { fyo } = this;
    const [b] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['party', 'submitted', 'cancelled', 'returnAgainst'],
      filters: { name: bill },
    })) as Record<string, unknown>[];
    if (!b?.submitted || b.cancelled)
      throw refuse(`${at}bill`, `${bill} isn't a posted bill that stands.`);
    if (b.returnAgainst)
      throw refuse(`${at}bill`, `${bill} is a debit note, not a bill.`);
    if (b.party !== this.party)
      throw refuse(
        `${at}bill`,
        `${bill} is of ${String(b.party)}, not of the declaration's supplier.`
      );
    const [item] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['amount'],
      filters: { name: line, parent: bill },
    })) as { amount: unknown }[];
    if (!item) throw refuse(`${at}billLine`, `${bill} has no such line.`);
    return share(fyo.pesa(String(item.amount ?? 0)).round(4));
  }
}

/** What the standing declarations have of a bill's line. */
async function sharesOf(fyo: Fyo, line: string, but: unknown) {
  const rows = (await fyo.db.getAllRaw(CUSTOMS_DECLARATION_LINE, {
    fields: ['parent', 'billShare'],
    filters: { billLine: line },
  })) as { parent: string; billShare: unknown }[];
  let sum = 0n;
  for (const r of rows)
    if (
      r.parent !== but &&
      (await standing(fyo, CUSTOMS_DECLARATION, { name: r.parent }, but)).length
    )
      sum += share(r.billShare);
  return sum;
}

export class CustomsBooking extends CustomsPaper {
  async assertCanStand(along: Doc[] = []) {
    const { fyo } = this;
    const d = await theDeclaration(fyo, this.declaration, along);
    const [other] = await standing(
      fyo,
      CUSTOMS_BOOKING,
      { declaration: text(this.declaration) },
      this.name,
      ['entry']
    );
    if (other)
      throw refuse(
        'declaration',
        `${d.number} has its entry already, ${String(
          other.entry
        )}. If that is wrong, cancel that booking first.`
      );
    if (!(await theEntry(fyo, 'entry', this.entry)).input)
      throw refuse('entry', `${text(this.entry)} puts no VAT on 1331 or 1332.`);
  }
}

export class CustomsSlip extends CustomsPaper {
  async validate() {
    await super.validate();
    if (!text(this.slipNo)) throw refuse('slipNo', 'is missing.');
    checkDong(this as unknown as Record<string, unknown>, {
      vat: 'required',
      duty: 'optional',
      otherTaxes: 'optional',
    });
  }

  async assertCanStand(along: Doc[] = []) {
    const { fyo } = this;
    const d = await theDeclaration(fyo, this.declaration, along);
    const others: Record<string, unknown>[] = [
      ...(await standing(
        fyo,
        CUSTOMS_SLIP,
        { declaration: text(this.declaration) },
        this.name,
        ['slipNo', 'vat']
      )),
      ...along
        .filter((x) => x.schemaName === CUSTOMS_SLIP)
        .map((x) => ({ slipNo: x.slipNo, vat: x.vat })),
    ];
    const number = text(this.slipNo);
    if (others.some((x) => text(x.slipNo) === number))
      throw refuse('slipNo', `${number} is entered for ${d.number} already.`);
    const paid = others.reduce((n, x) => n + BigInt(text(x.vat)), 0n);
    if (paid + BigInt(text(this.vat)) > d.vat)
      throw refuse(
        'vat',
        `the slips would have more VAT than declaration ${d.number}: ${String(
          d.vat
        )} đồng, of which ${String(paid)} is paid.`
      );
    const e = await theEntry(fyo, 'paidBy', this.paidBy);
    // From 1331 straight to the bank: the entry that books it pays it too.
    if (!e.imports && !e.input)
      throw refuse(
        'paidBy',
        `${text(this.paidBy)} takes nothing off 33312, the VAT owed to customs.`
      );
  }
}
