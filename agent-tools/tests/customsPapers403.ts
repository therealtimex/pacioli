/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: an import's papers for the specs: declaration, booking and slip.
 * Amounts in million đồng; everything is synthetic (shared rule 9).
 */
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import type { PapersOf } from 'models/regionalModels/vn/customsPapers';
import { decideApproval, requestApproval } from '../approvals';
import { dateFromISO, dateToISO } from '../money';
import { Any, TOKEN } from './vatCompany287';
import type { Company } from './vatFiled403';

const dong = (v: number) => String(Math.round(v * 1e6));
/** A declaration's number: 12 digits. */
export const numbered = (n: number) => String(107_000_000_000 + n);

const KEY = 'customs-403';
/** Entered, and approved by a person: so they stand. */
const submit = async (c: Company, schema: PapersOf, values: Any) => {
  const doc = c.fyo.doc.getNewDoc(schema, values) as Any;
  await doc.sync();
  const { record } = await requestApproval(c.fyo, {
    schemaName: schema,
    name: doc.name,
    action: 'confirm',
    agentId: 'agent',
    reason: 'test',
    key: `${KEY}-${schema}-${String(doc.name)}`,
  });
  await decideApproval(
    c.fyo,
    record.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
    },
    TOKEN
  );
  await doc.load();
  return doc;
};

export interface Goods {
  value: number;
  vat: number;
  duty?: number;
  /** The supplier's bill, the number of its line from 0, and the share. */
  of?: [bill: Any, line: number, share: number];
}
export const declare = (
  c: Company,
  n: number,
  date: string,
  goods: Goods[],
  more: Any = {}
) =>
  submit(c, CUSTOMS_DECLARATION, {
    declarationNo: numbered(n),
    date: dateFromISO(date),
    party: 'NCC',
    rows: goods.map(({ value, vat, duty, of }) => ({
      goods: 'Máy',
      customsValue: dong(value),
      vat: dong(vat),
      ...(duty === undefined ? {} : { duty: dong(duty) }),
      ...(of
        ? {
            bill: of[0].name,
            billLine: of[0].items[of[1]].name,
            billShare: dong(of[2]),
          }
        : {}),
    })),
    ...more,
  });
export const book = (c: Company, declaration: Any, entry: Any) =>
  submit(c, CUSTOMS_BOOKING, {
    declaration: declaration.name,
    entry: entry.name,
  });
export const slip = (
  c: Company,
  declaration: Any,
  slipNo: string,
  date: string,
  vat: number,
  paidBy: Any,
  more: Any = {}
) =>
  submit(c, CUSTOMS_SLIP, {
    slipNo,
    date: dateFromISO(date),
    declaration: declaration.name,
    vat: dong(vat),
    paidBy: paidBy.name,
    ...more,
  });

/**
 * A declaration's slip is cancelled with the entry that paid it, and both are
 * entered again with these changes; or, with null, only the entry goes.
 */
export const again = async (
  c: Company,
  declaration: Any,
  more: { date?: string; slipNo?: string } | null
) => {
  const [{ name }] = (await c.fyo.db.getAllRaw(CUSTOMS_SLIP, {
    fields: ['name'],
    filters: {
      declaration: declaration.name,
      submitted: true,
      cancelled: false,
    },
  })) as Any[];
  const old = (await c.fyo.doc.getDoc(CUSTOMS_SLIP, name)) as Any;
  const entry = (await c.fyo.doc.getDoc('JournalEntry', old.paidBy)) as Any;
  await entry.cancel();
  if (!more) return;
  await old.cancel();
  const vat = Number(old.vat) / 1e6;
  const date = more.date ?? (dateToISO(old.date) as string);
  const paid = await c.entry(date, [
    ['33312', vat],
    ['1121', -vat],
  ]);
  await slip(c, declaration, more.slipNo ?? old.slipNo, date, vat, paid);
};

/** Cleared and booked on a day, and paid on another, or not. */
export const imported = async (
  c: Company,
  n: number,
  day: string,
  vat: number,
  paidOn: string | null = day
) => {
  const entry = await c.entry(day, [
    ['1331', vat],
    ['33312', -vat],
  ]);
  const d = await declare(c, n, day, [{ value: vat * 10, vat }]);
  await book(c, d, entry);
  if (!paidOn) return d;
  const paid = await c.entry(paidOn, [
    ['33312', vat],
    ['1121', -vat],
  ]);
  await slip(c, d, `S${n}`, paidOn, vat, paid);
  return d;
};
