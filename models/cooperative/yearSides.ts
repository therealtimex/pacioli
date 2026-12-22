/**
 * Pacioli (issue 265, task co1 round 2 step 4): a cooperative's year split
 * into income from members, from others and the indivisible fund's, by the
 * decree (113/2024 Art. 20; from 2027-02-01, 440/2026 Art. 24).
 *
 * 1. Every income and expense row of the year goes to a side, before tax:
 *    by its line's purpose (linePurposes.ts), else by the table
 *    (regionalModels/vn/cooperativeSides.ts). Management costs are shared
 *    between members and others on the basis the owner stated.
 * 2. Less each side's part of income tax, as the owner stated it.
 * 3. The sides add up to the year's income after tax, or it is a fault.
 * 4. Never more than that income is paid out (sideShares.ts, payOut).
 *
 * **Nothing is guessed:** what isn't known is in `pending`, with its amount
 * and why, and while there is any, `sides` and `paid` are null. The ledger
 * is the amount; an entry's lines only give the shares.
 */
import type { Fyo } from 'fyo';
import {
  agreementOn,
  Agreements,
  agreementsInForce,
} from 'models/cooperative/agreements';
import {
  isOfficialOn,
  MemberRow,
  memberRows,
} from 'models/cooperative/cooperative';
import {
  entryIncome,
  entryParties,
  EntryParties,
} from 'models/cooperative/entryIncome';
import {
  indivisibleAssets,
  indivisibleFundAccounts,
} from 'models/cooperative/indivisible';
import {
  CooperativePurpose,
  CooperativeSide,
  hasLinePurposes,
  LinePurpose,
  LinePurposes,
  MarkNotCounted,
  PurposePart,
  sideOfPurpose,
} from 'models/cooperative/linePurposes';
import {
  CountedInvoice,
  countedMarks,
} from 'models/cooperative/memberTransaction';
import { ShipmentSales } from 'models/cooperative/shipmentSales';
import {
  payOut,
  shareByLines,
  SideAmounts,
  wholeWeights,
} from 'models/cooperative/sideShares';
import {
  CostListItem,
  readStatementValue,
  StatementValues,
  ValueKind,
  VALUE_KINDS,
} from 'models/cooperative/statementValues';
import { COOP_YEAR_STATEMENT } from 'models/cooperative/yearStatements';
import {
  defaultSide,
  isFinancialIncome,
  maySharePurpose,
  SideRow,
} from 'models/regionalModels/vn/cooperativeSides';
import type { Q } from 'models/ownership/dayShares';
import { ModelNameEnum } from 'models/types';

/**
 * Why an amount has no side yet:
 * - `mark`: a cost only its line's purpose can place;
 * - `confirm`: for the list the owner gives a side to;
 * - `agreement`: a sale to a member with no written agreement recorded, or
 *   an entry's income from one;
 * - `nobody`: an entry's income said to be for members, which names none;
 * - `several`: the same, on an entry with several parties who aren't all
 *   members under an agreement (entryIncome.ts);
 * - `sale`: goods shipped on no posted invoice Pacioli can find;
 * - `loss`: an indivisible asset sold at a loss, which no rule covers;
 * - `lines`: an entry with no line the row can go to;
 * - `basis`, `tax`: the owner hasn't stated it;
 * - `basis-moved`, `tax-moved`: stated, and the books have changed since;
 * - `interest`: the owner said some interest is on the indivisible fund's
 *   savings, and none of it is on the fund's side.
 */
export type PendingWhy =
  | 'mark'
  | 'confirm'
  | 'agreement'
  | 'nobody'
  | 'several'
  | 'sale'
  | 'loss'
  | 'lines'
  | 'basis'
  | 'basis-moved'
  | 'tax'
  | 'tax-moved'
  | 'interest';

export interface PendingAmount {
  why: PendingWhy;
  /** What it adds to the year's income; a cost is below zero. */
  amount: bigint;
  account: string;
  documentType: string;
  document: string;
  /** The line's row name, where there is one. */
  line: string;
  party: string;
  /** Why `agreement`: the day it is read on, its sale's or its bill's. */
  agreedOn?: string;
  /** The same, on a shipment: the invoice its goods were sold on. */
  invoice?: string;
}

/** Where a waiting amount is, and what says whose it is. */
interface WaitsAt {
  line: string;
  /** The member a mark names. */
  member: string;
  /** The day of an entry, which is no sale. */
  date?: string;
  /** The invoice a shipment's goods were sold on. */
  invoice?: string;
}

/** A sale's line, and the shares of it that are a member's use. */
export interface MemberLine {
  item: string;
  account: string;
  /** What it was worth after its discounts, in the invoice's currency. */
  value: string;
  members: { party: string; share: Q }[];
}

/**
 * A sale's lines with a member named for them (a household's) or said to be
 * for the customer, that count with others because that member wasn't an
 * official one that day, or their agreement doesn't cover it.
 */
export interface LeftOut {
  notMember: MemberLine[];
  outside: MemberLine[];
  /** Every line names a member, so the customer isn't who it goes by. */
  allNamed: boolean;
}

/** An entry's income said to be for members, and who it is with. */
export interface EntryAmount {
  party: string;
  name: string;
  date: string;
  amount: bigint;
}

export interface YearSides {
  income: bigint;
  /** Income rows alone, which a basis by revenue was stated on. */
  revenue: bigint;
  /** Before tax, management costs shared; null while any is pending. */
  beforeTax: SideAmounts | null;
  /** After tax; one can be below zero. */
  sides: SideAmounts | null;
  /** What each side is paid: never more than the income in all. */
  paid: SideAmounts | null;
  /** Management and other shared costs, below zero. */
  shared: bigint;
  /** The year's income tax, a cost above zero. */
  tax: bigint;
  pending: PendingAmount[];
  /** Statements in force Pacioli can't read: not applied. */
  unreadable: ValueKind[];
  /** Marks in force that count nowhere. */
  marks: MarkNotCounted[];
  /** Returns whose copy says otherwise than their original's line. */
  returnsDiffer: string[];
  /**
   * Sales with a line that is a member's use, all their lines: use by sales
   * counts what the members' income does, no more.
   */
  memberLines: ReadonlyMap<string, MemberLine[]>;
  /** What the owner said was for a member, and their day left out. */
  leftOut: ReadonlyMap<string, LeftOut>;
  /** The same for entries' income, which has no lines of items. */
  entriesLeftOut: Record<'notMember' | 'outside', EntryAmount[]>;
  /**
   * Entries' income counted with members, which is in nobody's use: use is
   * counted from invoices. Empty in a year that can't be separated.
   */
  entriesNotInUse: EntryAmount[];
  /**
   * In a year that can't be separated: sales to members with no agreement
   * recorded. The split no longer waits for them, but use does.
   */
  useWaits: PendingAmount[];
  /** Financial income not on the indivisible fund's side, by line. */
  interest: PendingAmount[];
  /** Whether a line of it is the fund's already. */
  fundHasInterest: boolean;
  notSeparable: boolean;
}

type Row = Record<string, unknown>;
type Part = {
  amount: bigint;
  /** null: nobody gave it a purpose. */
  purpose: CooperativePurpose | null;
  /** By the owner's mark, not by the line's own field. */
  marked: boolean;
  /** The household's member the mark names, or ''. */
  member: string;
  line: string;
};
type Placed = CooperativeSide | 'shared' | 'tax' | PendingWhy;

const SIDES: readonly string[] = ['members', 'others', 'fund'];
const text = (v: unknown) => String(v ?? '');
const NO_SIDES = (): SideAmounts => ({ members: 0n, others: 0n, fund: 0n });

/** A decimal string as whole units of 10^-20, to weigh lines by. */
export function weightOf(decimal: string): bigint {
  const neg = decimal.startsWith('-');
  const [whole, part = ''] = decimal.replace('-', '').split('.');
  const n = BigInt(`${whole || '0'}${part.slice(0, 20).padEnd(20, '0')}`);
  return neg ? -n : n;
}

/** A discount its line's own row doesn't have taken off (after tax). */
const takenOff = (l: LinePurpose) => weightOf(l.posted) - weightOf(l.value);

/** The row such discounts are posted to. */
const isDiscountRow = (account: string, lines: readonly LinePurpose[]) =>
  lines[0]?.discountAccount === account && lines.some((l) => takenOff(l));

/** The newest statement of each kind for the year, read strictly. */
export async function yearStatementValues(fyo: Fyo, fiscalYear: string) {
  const values: Partial<StatementValues> = {};
  const unreadable: ValueKind[] = [];
  if (!fyo.schemaMap[COOP_YEAR_STATEMENT]) return { values, unreadable };
  const rows = (await fyo.db.getAllRaw(COOP_YEAR_STATEMENT, {
    fields: ['name', 'kind', 'value'],
    filters: { fiscalYear, withdrawn: false },
  })) as Row[];
  for (const kind of VALUE_KINDS) {
    const newest = rows
      .filter((r) => r.kind === kind)
      .sort((a, b) => Number(b.name) - Number(a.name))[0];
    if (!newest) continue;
    const value = readStatementValue(kind, newest.value);
    if (value) Object.assign(values, { [kind]: value });
    else unreadable.push(kind);
  }
  return { values, unreadable };
}

class YearSplit {
  private readonly tree = new Map<
    string,
    { root: string; number: string; parent: string }
  >();
  private sales = new Map<string, CountedInvoice>();
  private readonly originals = new Map<string, string>();
  members: MemberRow[] = [];
  agreements: Agreements = { written: [], nothing: [] };
  private funds: string[] = [];
  /** Entries that sell an indivisible asset, with its depreciation account. */
  private readonly disposals = new Map<string, Set<string>>();
  private readonly toFund = new Set<string>();

  readonly sums = NO_SIDES();
  shared = 0n;
  tax = 0n;
  /** Financial income not on the fund's side, and whether any is on it. */
  readonly interest: PendingAmount[] = [];
  fundHasInterest = false;
  readonly pending: PendingAmount[] = [];
  readonly returnsDiffer = new Set<string>();
  readonly memberLines = new Map<string, MemberLine[]>();
  readonly leftOut = new Map<string, LeftOut>();
  readonly entriesLeftOut: YearSides['entriesLeftOut'] = {
    notMember: [],
    outside: [],
  };
  readonly entriesNotInUse: EntryAmount[] = [];
  private entries?: Promise<Map<string, EntryParties>>;
  checkMembers = true;
  private readonly shipments: ShipmentSales;
  private worths?: Promise<Map<string, Map<string, bigint>>>;

  constructor(
    private readonly fyo: Fyo,
    private readonly purposes: LinePurposes,
    private readonly list: readonly CostListItem[]
  ) {
    this.shipments = new ShipmentSales(fyo);
  }

  async load(checkMembers: boolean) {
    const { fyo } = this;
    this.checkMembers = checkMembers;
    for (const a of (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'rootType', 'accountNumber', 'parentAccount'],
    })) as Row[])
      this.tree.set(text(a.name), {
        root: text(a.rootType),
        number: text(a.accountNumber),
        parent: text(a.parentAccount),
      });
    this.members = await memberRows(fyo);
    this.agreements = await agreementsInForce(fyo);
    this.sales = await countedMarks(
      fyo,
      ModelNameEnum.SalesInvoice,
      checkMembers ? this.members : null
    );
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name', 'returnAgainst'],
      filters: { submitted: true, cancelled: false },
    })) as Row[])
      if (r.returnAgainst)
        this.originals.set(text(r.name), text(r.returnAgainst));
    this.funds = await indivisibleFundAccounts(fyo);
    await this.loadDisposals();
  }

  /** A disposal credits the asset's own account on a line naming it. */
  private async loadDisposals() {
    const indivisible = [...(await indivisibleAssets(this.fyo))];
    if (!indivisible.length) return;
    const assets = new Map(
      (
        (await this.fyo.db.getAllRaw(ModelNameEnum.FixedAsset, {
          fields: ['name', 'assetAccount', 'depreciationExpenseAccount'],
          filters: { name: ['in', indivisible] } as never,
        })) as Row[]
      ).map((a) => [text(a.name), a])
    );
    const lines = (await this.fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'account', 'credit', 'fixedAsset'],
      filters: { fixedAsset: ['in', indivisible] } as never,
    })) as Row[];
    for (const l of lines) {
      const asset = assets.get(text(l.fixedAsset));
      if (!asset || text(l.account) !== text(asset.assetAccount)) continue;
      if (!this.fyo.pesa(text(l.credit) || '0').isPositive()) continue;
      const due = this.disposals.get(text(l.parent)) ?? new Set<string>();
      due.add(text(asset.depreciationExpenseAccount));
      this.disposals.set(text(l.parent), due);
    }
  }

  rootOf(account: string): 'Income' | 'Expense' | null {
    const root = this.tree.get(account)?.root;
    return root === 'Income' || root === 'Expense' ? root : null;
  }

  /** A journal entry that credits the indivisible fund's account. */
  noteFundCredit(account: string, type: string, name: string, net: bigint) {
    if (
      type === (ModelNameEnum.JournalEntry as string) &&
      net > 0n &&
      this.funds.includes(account)
    )
      this.toFund.add(name);
  }

  private numbersOf(account: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let a = account; a && !seen.has(a); ) {
      seen.add(a);
      const node = this.tree.get(a);
      if (!node) break;
      if (node.number) out.push(node.number);
      a = node.parent;
    }
    return out;
  }

  /** A member's use of the cooperative: the lines on the members' side. */
  private noteMemberLines(name: string, lines: readonly LinePurpose[]) {
    const sale = this.saleOf(name);
    if (!sale) return;
    // The customer's own use, or for a household's sale its member's. A fee
    // or a resale paid by someone else is in no member's use.
    const own = this.toOfficial(sale) ? sale.party : '';
    const those = (counts: (p: PurposePart) => boolean) =>
      lines.map((l) => ({
        item: l.item,
        account: l.account,
        value: l.value,
        members: l.parts
          .filter((p) => (own || p.member) && counts(p))
          .map((p) => ({ party: own || p.member, share: p.share })),
      }));
    const some = (of: MemberLine[]) => of.some((l) => l.members.length);
    const forMembers = those((p) => this.sideOfSale(p, name) === 'members');
    if (some(forMembers)) this.memberLines.set(name, forMembers);
    // An invoice marked With members is named whole, by its customer.
    if (sale.mark === 'internal') return;
    const said = (p: PurposePart) =>
      !!p.purpose &&
      sideOfPurpose(p.purpose) === 'members' &&
      this.sideOfSale(p, name) === 'others';
    const gone = (p: PurposePart) =>
      !own && !this.officialOn(p.member, sale.date);
    const notMember = those((p) => said(p) && gone(p));
    const outside = those((p) => said(p) && !gone(p));
    const allNamed =
      !own &&
      !!lines.length &&
      lines.every((l) => l.parts.every((p) => p.member));
    if (some(notMember) || some(outside) || allNamed)
      this.leftOut.set(name, { notMember, outside, allNamed });
  }

  /** Every income and expense amount of one document, by account. */
  async place(
    type: string,
    name: string,
    amounts: ReadonlyMap<string, bigint>
  ) {
    const lines = hasLinePurposes(type)
      ? await this.purposes.of(type, name)
      : [];
    if (lines.some((l) => l.copyDiffers)) this.returnsDiffer.add(name);
    if (type === (ModelNameEnum.SalesInvoice as string))
      this.noteMemberLines(name, lines);
    const disposal = this.disposals.get(name);
    const isDisposal =
      !!disposal && type === (ModelNameEnum.JournalEntry as string);
    let gain = 0n;
    const fundRows: [string, bigint][] = [];
    for (const [account, amount] of amounts) {
      if (!amount) continue;
      const row: SideRow = {
        numbers: this.numbersOf(account),
        root: this.rootOf(account)!,
        referenceType: type,
        // Depreciation still due is a cost of using the asset, not of
        // selling it: it stays on its own account's side.
        sellsIndivisibleAsset: isDisposal && !disposal.has(account),
        movesToFund:
          type === (ModelNameEnum.JournalEntry as string) &&
          this.toFund.has(name),
        discountsSale:
          type === (ModelNameEnum.SalesInvoice as string) &&
          isDiscountRow(account, lines),
      };
      const parts = this.partsOf(account, amount, lines);
      if (!parts) {
        this.wait('lines', amount, account, type, name);
        continue;
      }
      for (const p of parts) {
        if (!p.purpose && row.sellsIndivisibleAsset) {
          gain += p.amount;
          fundRows.push([account, p.amount]);
          continue;
        }
        await this.placePart(p, row, account, type, name);
      }
    }
    // Read as one entry: at a loss, the rule gives it no side.
    if (gain < 0n)
      for (const [account, amount] of fundRows)
        this.wait('loss', amount, account, type, name);
    else this.sums.fund += gain;
  }

  /**
   * A row's amount over the lines posted to its account; one that isn't a
   * line's (a discount, points, rounding) over all the lines.
   */
  private partsOf(
    account: string,
    amount: bigint,
    lines: readonly LinePurpose[]
  ): Part[] | null {
    if (!lines.length)
      return [{ amount, purpose: null, marked: false, member: '', line: '' }];
    const own = lines.filter((l) => l.account === account);
    // A discount after tax has a row of its own, which goes by what came off
    // each line; and where it posts to a line's account, by what is left.
    const discount = isDiscountRow(account, lines);
    const weight = (l: LinePurpose) =>
      discount && !own.length
        ? takenOff(l)
        : weightOf(discount || !own.length ? l.value : l.posted);
    const parts = (own.length ? own : lines).flatMap((l) =>
      l.parts.map((p) => ({
        weight: weight(l),
        share: p.share,
        purpose: p.purpose,
        marked: p.from === 'mark',
        member: p.member,
        line: l.line,
      }))
    );
    const [first] = parts;
    if (parts.length === 1) return [{ ...first, amount }];
    // Line by line, so what is missing names the line to mark.
    const shares = shareByLines(amount, wholeWeights(parts));
    if (shares) return parts.map((p, i) => ({ ...p, amount: shares[i] }));
    // The lines cancel out: only one purpose, or none, for all still says.
    return parts.every(
      (p) =>
        p.purpose === first.purpose &&
        p.marked === first.marked &&
        p.member === first.member
    )
      ? [{ ...first, amount, line: '' }]
      : null;
  }

  private async placePart(
    p: Part,
    row: SideRow,
    account: string,
    type: string,
    name: string
  ) {
    const side = defaultSide(row);
    // The owner's mark on a shipment is only for goods on no invoice.
    if (side === 'sale' && type === (ModelNameEnum.Shipment as string)) {
      await this.placeShipment(p, account, name);
      return;
    }
    if (
      p.purpose &&
      sideOfPurpose(p.purpose) === 'members' &&
      type === (ModelNameEnum.JournalEntry as string) &&
      row.root === 'Income'
    ) {
      await this.placeEntryIncome(
        { ...p, purpose: p.purpose },
        row,
        account,
        name
      );
      return;
    }
    const placed: Placed = p.purpose
      ? this.byPurpose({ ...p, purpose: p.purpose }, type, name)
      : side === 'sale'
      ? this.unmarkedSale(name)
      : side === 'confirm'
      ? this.listed(account, name, row)
      : side === 'unknown'
      ? 'mark'
      : side;
    if (isFinancialIncome(row)) {
      if (placed === 'fund') this.fundHasInterest = true;
      else this.noteInterest(p, account, type, name);
    }
    this.put(placed, p, account, type, name);
  }

  /** Financial income that isn't on the fund's side, line by line. */
  private noteInterest(
    p: Pick<Part, 'amount' | 'line'>,
    account: string,
    documentType: string,
    document: string
  ) {
    const { amount, line } = p;
    this.interest.push({
      why: 'interest',
      amount,
      account,
      documentType,
      document,
      line,
      party: '',
    });
  }

  /** An entry's income for members, by who it is with (entryIncome.ts). */
  private async placeEntryIncome(
    p: Part & { purpose: CooperativePurpose },
    row: SideRow,
    account: string,
    name: string
  ) {
    this.entries ??= entryParties(this.fyo);
    const entry = (await this.entries).get(name) ?? {
      date: '',
      debit: [],
      credit: [],
    };
    const lowersIncome = p.amount < 0n;
    const found = entryIncome({ ...p, lowersIncome }, entry, this);
    const { amount } = p;
    const of = (parties: readonly string[]): EntryAmount => ({
      party: parties.join(', '),
      name,
      date: entry.date,
      amount,
    });
    if (found.left) this.entriesLeftOut[found.left].push(of(found.parties));
    if (found.members.length) this.entriesNotInUse.push(of(found.members));
    if (isFinancialIncome(row))
      this.noteInterest(p, account, ModelNameEnum.JournalEntry, name);
    this.put(
      found.side,
      {
        amount,
        line: p.line,
        member: found.parties.join(', '),
        date: entry.date,
      },
      account,
      ModelNameEnum.JournalEntry,
      name
    );
  }

  private put(
    placed: Placed,
    p: { amount: bigint } & WaitsAt,
    account: string,
    type: string,
    name: string
  ) {
    if (SIDES.includes(placed))
      this.sums[placed as CooperativeSide] += p.amount;
    else if (placed === 'shared') this.shared += p.amount;
    else if (placed === 'tax') this.tax -= p.amount;
    else this.wait(placed as PendingWhy, p.amount, account, type, name, p);
  }

  private wait(
    why: PendingWhy,
    amount: bigint,
    account: string,
    documentType: string,
    document: string,
    at: WaitsAt = { line: '', member: '' }
  ) {
    if (!amount) return;
    const sale = this.saleOf(at.invoice || document);
    const waiting = { why, amount, account, documentType, document };
    if (why !== 'agreement') {
      const party = at.member || (sale?.party ?? '');
      this.pending.push({ ...waiting, line: at.line, party });
      return;
    }
    // Whose agreement, and on which day, as byPurpose reads it.
    const customer = sale && this.toOfficial(sale) ? sale.party : '';
    this.pending.push({
      ...waiting,
      line: at.line,
      party: customer || at.member || (sale?.party ?? ''),
      agreedOn: sale?.date ?? at.date ?? '',
      ...(at.invoice ? { invoice: sale?.name ?? at.invoice } : {}),
    });
  }

  /** A sale, or the one it returns. */
  private saleOf(invoice: string): CountedInvoice | undefined {
    return this.sales.get(this.originals.get(invoice) ?? invoice);
  }

  /** A sale to a member, by the written agreement on its day. */
  private toMember(party: string, date: string): Placed {
    const on = agreementOn(this.agreements, party, date);
    return on === 'covered'
      ? 'members'
      : on === 'outside'
      ? 'others'
      : 'agreement';
  }

  /** To an official member that day, or marked With members (as marked). */
  private toOfficial(sale: CountedInvoice): boolean {
    return (
      sale.mark === 'internal' ||
      isOfficialOn(this.members, sale.party, sale.date)
    );
  }

  /** The member the owner named for a household; as marked, unchecked. */
  private officialOn(member: string, date: string): boolean {
    return !this.checkMembers || isOfficialOn(this.members, member, date);
  }

  /** The side of a part of a sale's line. */
  private sideOfSale(p: PurposePart, name: string): Placed {
    return p.purpose
      ? this.byPurpose(
          { purpose: p.purpose, marked: p.from === 'mark', member: p.member },
          ModelNameEnum.SalesInvoice,
          name
        )
      : this.unmarkedSale(name);
  }

  /** What a line was for: a sale for members needs an agreement too. */
  private byPurpose(
    p: { purpose: CooperativePurpose; marked: boolean; member: string },
    type: string,
    name: string
  ): Placed {
    const { purpose, marked, member } = p;
    const side = sideOfPurpose(purpose);
    if (side !== 'members' || type !== (ModelNameEnum.SalesInvoice as string))
      return side;
    const sale = this.saleOf(name);
    if (!sale) return side;
    if (this.toOfficial(sale)) return this.toMember(sale.party, sale.date);
    // Not an official member that day. A brokering fee still counts, and a
    // resale of members' produce the owner marked so. A member's household
    // counts as that member, whom the owner named.
    if (purpose === 'member-brokering') return side;
    if (purpose === 'member-produce')
      return marked && !sale.notMember ? side : 'others';
    return marked && member && this.officialOn(member, sale.date)
      ? this.toMember(member, sale.date)
      : 'others';
  }

  /** By the invoice's own mark, With members or With others. */
  private unmarkedSale(name: string): Placed {
    const sale = this.saleOf(name);
    return sale?.mark === 'internal'
      ? this.toMember(sale.party, sale.date)
      : 'others';
  }

  private listed(account: string, entry: string, row: SideRow): Placed {
    const item =
      this.list.find((i) => i.account === account && i.entry === entry) ??
      this.list.find((i) => i.account === account && !i.entry);
    if (!item) return 'confirm';
    if (item.side !== 'shared') return sideOfPurpose(item.side);
    return maySharePurpose(row) ? 'shared' : 'confirm';
  }

  /** What each shipment's goods were worth, by item: every one in one read. */
  private async shippedWorths(): Promise<Map<string, Map<string, bigint>>> {
    const out = new Map<string, Map<string, bigint>>();
    for (const s of (await this.fyo.db.getAllRaw(
      ModelNameEnum.StockLedgerEntry,
      {
        fields: ['referenceName', 'item', 'rate', 'quantity'],
        filters: { referenceType: ModelNameEnum.Shipment },
      }
    )) as Row[]) {
      const worth = out.get(text(s.referenceName)) ?? new Map<string, bigint>();
      const value = this.fyo
        .pesa(text(s.rate) || '0')
        .mul(Math.abs(Number(s.quantity ?? 0)));
      worth.set(
        text(s.item),
        (worth.get(text(s.item)) ?? 0n) + weightOf(value.store)
      );
      out.set(text(s.referenceName), worth);
    }
    return out;
  }

  /** The cost of goods sold, on the side of the sale of each item. */
  private async placeShipment(
    { amount, purpose, line }: Pick<Part, 'amount' | 'purpose' | 'line'>,
    account: string,
    name: string
  ) {
    const type: string = ModelNameEnum.Shipment;
    // Goods on no invoice: where the owner put them, else not known.
    const unbilled: Placed = purpose ? sideOfPurpose(purpose) : 'sale';
    const at = (to: Placed, member: string, invoice: string) => ({
      line: to === 'sale' ? line : '',
      member,
      invoice,
    });
    this.worths ??= this.shippedWorths();
    const worth = (await this.worths).get(name) ?? new Map<string, bigint>();
    const sold = await this.shipments.soldOn(name);
    const parts: {
      weight: bigint;
      share: { n: bigint; d: bigint };
      to: Placed;
      member: string;
      invoice: string;
    }[] = [];
    for (const u of sold) {
      const all = sold
        .filter((x) => x.item === u.item)
        .reduce((s, x) => s + x.units, 0n);
      const weight = worth.get(u.item) ?? 0n;
      if (!all || !weight) continue;
      for (const to of await this.sidesOfUnits(u, unbilled))
        parts.push({
          weight,
          share: { n: u.units * to.share.n, d: all * to.share.d },
          to: to.side,
          member: to.member,
          // The agreement is asked for by the sale: its member and its day.
          invoice: to.side === 'agreement' ? u.invoice ?? '' : '',
        });
    }
    const only = parts[0];
    if (
      only &&
      parts.every(
        (p) =>
          p.to === only.to &&
          p.member === only.member &&
          p.invoice === only.invoice
      )
    ) {
      const { to, member, invoice } = only;
      this.put(to, { amount, ...at(to, member, invoice) }, account, type, name);
      return;
    }
    const shares = shareByLines(amount, wholeWeights(parts));
    if (!shares)
      this.put(
        unbilled,
        { amount, ...at(unbilled, '', '') },
        account,
        type,
        name
      );
    else
      parts.forEach((p, i) =>
        this.put(
          p.to,
          { amount: shares[i], ...at(p.to, p.member, p.invoice) },
          account,
          type,
          name
        )
      );
  }

  /** The sides of units sold on an invoice, by its lines of the item. */
  private async sidesOfUnits(
    u: { item: string; invoice: string | null; line: string | null },
    unbilled: Placed
  ): Promise<{ side: Placed; share: Q; member: string }[]> {
    const unknown = {
      side: unbilled,
      share: { n: 1n, d: 1n },
      member: '',
    };
    if (!u.invoice) return [unknown];
    const { invoice } = u;
    const lines = (
      await this.purposes.of(ModelNameEnum.SalesInvoice, invoice)
    ).filter((l) => (u.line ? l.line === u.line : l.item === u.item));
    const all = lines.reduce((s, l) => s + l.units, 0n);
    // Shipped, but on no line of the invoice.
    if (!all) return [unknown];
    return lines.flatMap((l) =>
      l.parts.map((p) => ({
        side: this.sideOfSale(p, invoice),
        member: p.member,
        share: { n: l.units * p.share.n, d: all * p.share.d },
      }))
    );
  }
}

/** Whether the owner stated that the year's income can't be separated. */
export async function saidNotSeparable(
  fyo: Fyo,
  fiscalYear: string
): Promise<boolean> {
  return !!(await yearStatementValues(fyo, fiscalYear)).values['not-separable'];
}

/** Closing entries move the year's result; they are no income or cost. */
async function closingEntries(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: { entryType: 'Closing Entry' },
  })) as Row[];
  return new Set(rows.map((r) => text(r.name)));
}

/**
 * The year's split. `toUnits` gives an amount in the currency's smallest
 * unit, as the distribution counts it.
 */
export async function yearSides(
  fyo: Fyo,
  year: { fiscalYear: string; fromDate: string; toDate: string },
  toUnits: (v: unknown) => bigint,
  /** False: With members as marked, whoever was a member that day. */
  checkMembers = true
): Promise<YearSides> {
  const { values, unreadable } = await yearStatementValues(
    fyo,
    year.fiscalYear
  );
  const purposes = await LinePurposes.read(fyo, 'all');
  const split = new YearSplit(fyo, purposes, values['cost-list']?.items ?? []);
  await split.load(checkMembers);

  const closing = await closingEntries(fyo);
  const documents = new Map<
    string,
    { type: string; name: string; amounts: Map<string, bigint> }
  >();
  let income = 0n;
  let revenue = 0n;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false } as never,
  })) as Row[]) {
    const date = text(r.date).slice(0, 10);
    if (date < year.fromDate || date > year.toDate) continue;
    const type = text(r.referenceType);
    const name = text(r.referenceName);
    if (type === (ModelNameEnum.JournalEntry as string) && closing.has(name))
      continue;
    const account = text(r.account);
    const net = toUnits(r.credit) - toUnits(r.debit);
    split.noteFundCredit(account, type, name, net);
    const root = split.rootOf(account);
    if (!root) continue;
    income += net;
    if (root === 'Income') revenue += net;
    const k = `${type}\n${name}`;
    const doc = documents.get(k) ?? {
      type,
      name,
      amounts: new Map<string, bigint>(),
    };
    doc.amounts.set(account, (doc.amounts.get(account) ?? 0n) + net);
    documents.set(k, doc);
  }
  for (const d of documents.values())
    await split.place(d.type, d.name, d.amounts);

  const notSeparable = !!values['not-separable'];
  const total = (why: PendingWhy, amount: bigint) =>
    split.pending.push({
      why,
      amount,
      account: '',
      documentType: '',
      document: '',
      line: '',
      party: '',
    });

  // Management costs, on the basis the owner stated.
  const basis = values['management-basis'];
  const sums = { ...split.sums };
  if (split.shared) {
    const stands =
      !!basis &&
      toUnits(basis.revenue) === revenue &&
      toUnits(basis.management) === -split.shared;
    if (notSeparable) sums.others += split.shared;
    else if (!basis || !stands)
      total(basis ? 'basis-moved' : 'basis', split.shared);
    else {
      const part = BigInt(basis.numerator);
      const [members, others] = shareByLines(split.shared, [
        part,
        BigInt(basis.denominator) - part,
      ])!;
      sums.members += members;
      sums.others += others;
    }
  }
  const useWaits: PendingAmount[] = [];
  if (notSeparable) {
    // Art. 85(1): all of it counts as from others; the fund's stays its own.
    sums.others += sums.members;
    sums.members = 0n;
    for (let i = split.pending.length - 1; i >= 0; i--) {
      const p = split.pending[i];
      // What could be the fund's still has to be said.
      if (p.why === 'confirm' || p.why === 'loss' || p.why === 'lines')
        continue;
      sums.others += p.amount;
      split.pending.splice(i, 1);
      if (
        p.why === 'agreement' &&
        p.documentType === (ModelNameEnum.SalesInvoice as string)
      )
        useWaits.push(p);
    }
  }

  // Said to be the fund's, but on no line: it would still be shared out.
  const interest = split.interest.reduce((s, p) => s + p.amount, 0n);
  if (
    values['fund-interest']?.answer === 'yes' &&
    !split.fundHasInterest &&
    interest
  )
    total('interest', interest);

  // Income tax, in the parts the owner stated; they must add up to it.
  const parts = values.tax;
  const after = { ...sums };
  if (split.tax) {
    const stated = parts && {
      members: toUnits(parts.members),
      others: toUnits(parts.others),
      fund: toUnits(parts.fund),
    };
    if (!stated) total('tax', -split.tax);
    else if (stated.members + stated.others + stated.fund !== split.tax)
      total('tax-moved', -split.tax);
    else if (notSeparable) {
      after.others -= stated.members + stated.others;
      after.fund -= stated.fund;
    } else
      for (const side of Object.keys(after) as CooperativeSide[])
        after[side] -= stated[side];
  }

  const known = !split.pending.length;
  if (known && after.members + after.others + after.fund !== income)
    throw new Error(
      `yearSides: the sides add up to ${
        after.members + after.others + after.fund
      }, not ${income} (a bug).`
    );
  return {
    income,
    revenue,
    beforeTax: known ? sums : null,
    sides: known ? after : null,
    paid: known ? payOut(after) : null,
    shared: split.shared,
    tax: split.tax,
    pending: split.pending,
    unreadable,
    marks: await purposes.notCounted(),
    returnsDiffer: [...split.returnsDiffer].sort((a, b) => a.localeCompare(b)),
    memberLines: split.memberLines,
    leftOut: split.leftOut,
    entriesLeftOut: split.entriesLeftOut,
    entriesNotInUse: notSeparable ? [] : split.entriesNotInUse,
    useWaits,
    interest: split.interest,
    fundHasInterest: split.fundHasInterest,
    notSeparable,
  };
}
