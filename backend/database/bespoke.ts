import {
  Cashflow,
  IncomeExpense,
  LedgerStampRow,
  TopExpenses,
  TotalCreditAndDebit,
  TotalOutstanding,
} from 'utils/db/types';
import { ModelNameEnum } from '../../models/types';
import DatabaseCore from './core';
import { Asked, lastLinkOf, LedgerEnd, readLedgerEnd } from './ledgerEnd';
import { namesOf, RowOfValues, valuesOf } from './ledgerCheck';
import { LedgerHistory, LedgerRecord, OwnerAct } from './ledgerRecord';
import { emptyLogAtTheEnd } from './rowKeys';
import { writeAnew } from './tableAnew';
import { BespokeFunction } from './types';
import { DocItem, ReturnDocItem } from 'models/inventory/types';
import { addDays } from 'models/ownership/dayShares';
import { storedCalendarDate, toCalendarDate } from 'utils/dates';
import { safeParseFloat } from 'utils/index';

/** SQLite savepoint names: a plain identifier, never user input. */
const SAVEPOINT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
function savepointName(name: string): string {
  if (!SAVEPOINT.test(name)) {
    throw new Error(`invalid savepoint name ${JSON.stringify(name)}`);
  }
  return name;
}

export class BespokeQueries {
  [key: string]: BespokeFunction;

  /**
   * Pacioli (Spike 06 core-task r3): savepoints for models/dbTransaction.ts.
   * knex's SQLite pool holds one connection, so every query fyo makes between
   * `savepoint` and `releaseSavepoint` / `rollbackToSavepoint` runs inside
   * it. Outside a transaction, SQLite's SAVEPOINT opens one; releasing the
   * outermost savepoint commits it. transactionEnd.ts sees that none stays
   * open after an error.
   */
  static async savepoint(db: DatabaseCore, name: string): Promise<void> {
    await db.transaction!.savepoint(savepointName(name));
  }

  static async releaseSavepoint(db: DatabaseCore, name: string): Promise<void> {
    await db.transaction!.release(savepointName(name));
  }

  /** Undoes everything since the savepoint, then ends it. */
  static async rollbackToSavepoint(
    db: DatabaseCore,
    name: string
  ): Promise<void> {
    try {
      await db.transaction!.rollbackTo(savepointName(name));
    } finally {
      db.ledgerUndone();
    }
  }

  /** Issue 361: before the transaction of `ledgerAct`. */
  static async beforeLedgerAct(db: DatabaseCore): Promise<void> {
    return Promise.resolve(db.beforeLedgerAct());
  }

  /** Issue 361: the owner turns the record of the rows on, off, or again. */
  static async ledgerAct(
    db: DatabaseCore,
    act: OwnerAct,
    reason: string
  ): Promise<string> {
    return Promise.resolve(db.ledgerAct(act, reason));
  }

  /** The check of the rows against it, a step at a time. */
  static async ledgerSteps(
    db: DatabaseCore,
    wait: boolean,
    writes: boolean
  ): Promise<ReturnType<DatabaseCore['ledgerSteps']>> {
    return Promise.resolve(db.ledgerSteps(wait, writes));
  }

  /** For the owner's own page alone: tax numbers are in it. */
  static async ledgerValues(
    db: DatabaseCore,
    of: RowOfValues
  ): Promise<ReturnType<typeof valuesOf>> {
    return Promise.resolve(valuesOf(db.connection!, 'main', of));
  }

  /** What the customers and the like that a check found are called now. */
  static async ledgerNames(
    db: DatabaseCore,
    of: { table: string; id: string }[]
  ): Promise<(string | null)[]> {
    return Promise.resolve(namesOf(db.connection!, 'main', of));
  }

  /** The owner's acts, and what the checks found. */
  static async ledgerHistory(db: DatabaseCore): Promise<LedgerHistory> {
    return Promise.resolve(LedgerRecord.history(db.connection!));
  }

  static async hasLedgerRecord(db: DatabaseCore): Promise<boolean> {
    return Promise.resolve(LedgerRecord.any(db.connection!));
  }

  /** Issue 361: a link of no rows that says what happened to the file. */
  static async ledgerSays(db: DatabaseCore, what: string): Promise<void> {
    if (db.ledgerRecord?.where === 'main') db.ledgerRecord.says(what);
    return Promise.resolve();
  }

  /** Issue 361: null while a transaction is open: its links may be undone. */
  static async ledgerEnd(
    db: DatabaseCore,
    asked: Asked[]
  ): Promise<LedgerEnd | null> {
    const connection = db.connection!;
    return Promise.resolve(
      connection.inTransaction ? null : readLedgerEnd(connection, asked)
    );
  }
  static async lastLedgerLink(db: DatabaseCore): Promise<number | null> {
    return Promise.resolve(lastLinkOf(db.connection!));
  }

  /**
   * How many rows were written since the file was opened. An undo doesn't take
   * it back, so it shows that something wrote, also in a transaction undone.
   */
  static async rowsWritten(db: DatabaseCore): Promise<number> {
    return Promise.resolve(
      db.connection!.prepare('select total_changes()').pluck().get() as number
    );
  }

  /** SQLite's own look at one table: null, or what it says is wrong. */
  static async quickCheck(
    db: DatabaseCore,
    table: string
  ): Promise<string | null> {
    // Taken out since they were listed, as the record's keys are with it.
    if (!(await BespokeQueries.tablesOfFile(db)).includes(table)) return null;
    const said = db
      .connection!.prepare('select * from pragma_quick_check(?)')
      .pluck()
      .get(table) as string;
    return Promise.resolve(said === 'ok' ? null : said);
  }
  static async tablesOfFile(db: DatabaseCore): Promise<string[]> {
    return Promise.resolve(
      db
        .connection!.prepare(
          "select name from main.sqlite_master where type = 'table' order by name"
        )
        .pluck()
        .all() as string[]
    );
  }

  /** What that check found is kept in the record, if there is one. */
  static async ledgerChecked(db: DatabaseCore, result: string): Promise<void> {
    if (db.ledgerRecord?.where === 'main') db.ledgerRecord.checked(result);
    return Promise.resolve();
  }

  /**
   * Issue 310: whether what a write frees is overwritten with zeros, on this
   * connection. Otherwise a deleted or changed value can still be read in the
   * file's bytes until SQLite uses that place again. Where another program put
   * the file into WAL mode, its `-wal` is emptied after the transaction.
   */
  static async overwriteFreed(db: DatabaseCore, on: boolean): Promise<void> {
    await db.knex!.raw(`PRAGMA secure_delete = ${on ? 'ON' : 'OFF'}`);
    if (on) emptyLogAtTheEnd(db.connection!);
  }

  /** Issue 310: something went from these tables (tableAnew.ts). */
  static async writeAnew(db: DatabaseCore, tables: string[]): Promise<void> {
    for (const table of tables) writeAnew(db.connection!, table);
    return Promise.resolve();
  }

  /**
   * Issue 234 round 2: the what-if copy marker's rows (agent-tools/whatif/
   * builder.ts), read on this connection, so inside the posting's
   * savepoint; [] when the table isn't there. The what-if gate reads it.
   */
  static async readWhatIfMarker(
    db: DatabaseCore
  ): Promise<Record<string, unknown>[]> {
    const table = (await db.knex!.raw(
      "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = '__pacioli_whatif'"
    )) as unknown[];
    if (!table.length) return [];
    return (await db.knex!.raw('SELECT * FROM "__pacioli_whatif"')) as Record<
      string,
      unknown
    >[];
  }

  /**
   * Issue 360: sets `values` where `field` is still empty, or still lower,
   * in one statement; how many rows that hit (fyo/core/dbHandler.ts
   * `updateOneWay`).
   */
  static async updateOneWay(
    db: DatabaseCore,
    schemaName: string,
    name: string,
    field: string,
    values: Record<string, string | number>
  ): Promise<number> {
    const value = values[field];
    return await db.knex!(schemaName)
      .where({ name })
      .where((q) =>
        typeof value === 'number'
          ? void q.whereNull(field).orWhere(field, '<', value)
          : void q.whereNull(field).orWhere(field, '')
      )
      .update({ ...values, modified: new Date().toISOString() });
  }

  /**
   * Issue 414: sets `values` in the row that is still as `where` says, in one
   * statement; how many rows that hit (fyo/core/dbHandler.ts `updateIfStill`).
   */
  static async updateIfStill(
    db: DatabaseCore,
    schemaName: string,
    where: Record<string, string | number>,
    values: Record<string, string | number>
  ): Promise<number> {
    return await db.knex!(schemaName)
      .where(where)
      .update({ ...values, modified: new Date().toISOString() });
  }

  static async getLastInserted(
    db: DatabaseCore,
    schemaName: string
  ): Promise<number> {
    // The key's last name, read without the rest of the table. Nine digits
    // from 0 on: no name of ten digits comes after it, nor another text.
    const last = (await db.knex!(schemaName).max({ name: 'name' }).first()) as
      | { name?: unknown }
      | undefined;
    const name = String(last?.name ?? '');
    if (/^0\d{8}$/.test(name)) return Number(name);

    const lastInserted = (await db.knex!.raw(
      'select cast(name as int) as num from ?? order by num desc limit 1',
      [schemaName]
    )) as { num: number }[];

    const num = lastInserted?.[0]?.num;
    if (num === undefined) {
      return 0;
    }
    return num;
  }

  static async getTopExpenses(
    db: DatabaseCore,
    fromDate: string,
    toDate: string
  ) {
    const expenseAccounts = db
      .knex!.select('name')
      .from('Account')
      .where('rootType', 'Expense');

    const topExpenses = await db
      .knex!.select({
        total: db.knex!.raw('sum(cast(debit as real) - cast(credit as real))'),
      })
      .select('account')
      .from('AccountingLedgerEntry')
      .where('reverted', false)
      .where('account', 'in', expenseAccounts)
      .whereBetween('date', [fromDate, toDate])
      .groupBy('account')
      .orderBy('total', 'desc')
      .limit(5);
    return topExpenses as TopExpenses;
  }

  static async getTotalOutstanding(
    db: DatabaseCore,
    schemaName: string,
    fromDate: string,
    toDate: string
  ) {
    return (await db.knex!(schemaName)
      .sum({ total: 'baseGrandTotal' })
      .sum({ outstanding: 'outstandingAmount' })
      .where('submitted', true)
      .where('cancelled', false)
      .whereBetween('date', [fromDate, toDate])
      .first()) as TotalOutstanding;
  }

  static async getCashflow(db: DatabaseCore, fromDate: string, toDate: string) {
    const cashAndBankAccounts = db.knex!('Account')
      .select('name')
      .where('accountType', 'in', ['Cash', 'Bank'])
      .andWhere('isGroup', false);
    const dateAsMonthYear = db.knex!.raw(`strftime('%Y-%m', ??)`, 'date');
    return (await db.knex!('AccountingLedgerEntry')
      .where('reverted', false)
      .sum({
        inflow: 'debit',
        outflow: 'credit',
      })
      .select({
        yearmonth: dateAsMonthYear,
      })
      .where('account', 'in', cashAndBankAccounts)
      .whereBetween('date', [fromDate, toDate])
      .groupBy(dateAsMonthYear)) as Cashflow;
  }

  static async getIncomeAndExpenses(
    db: DatabaseCore,
    fromDate: string,
    toDate: string
  ) {
    const income = (await db.knex!.raw(
      `
      select sum(cast(credit as real) - cast(debit as real)) as balance, strftime('%Y-%m', date) as yearmonth
      from AccountingLedgerEntry
      where
        reverted = false and
        date between date(?) and date(?) and
        account in (
          select name
          from Account
          where rootType = 'Income'
        )
      group by yearmonth`,
      [fromDate, toDate]
    )) as IncomeExpense['income'];

    const expense = (await db.knex!.raw(
      `
      select sum(cast(debit as real) - cast(credit as real)) as balance, strftime('%Y-%m', date) as yearmonth
      from AccountingLedgerEntry
      where
        reverted = false and
        date between date(?) and date(?) and
        account in (
          select name
          from Account
          where rootType = 'Expense'
        )
      group by yearmonth`,
      [fromDate, toDate]
    )) as IncomeExpense['expense'];

    return { income, expense };
  }

  /**
   * Issue 309: what tells whether the ledger up to `toDate`'s end has changed.
   * Rows are only added or marked reverted. Those that a cancel adds count in
   * no balance, whatever their day, so they are left out. The debit is exact: whole units
   * and the digits after the point (11 at most) summed apart, as text, since
   * the second sum can be larger than a JS number holds.
   */
  static async getLedgerStamp(db: DatabaseCore, toDate: string) {
    const [row] = (await db.knex!.raw(
      `
      select
        count(*) as rows,
        coalesce(max(cast(name as int)), 0) as last,
        coalesce(sum(reverted), 0) as reverted,
        cast(coalesce(sum(cast(debit as int)), 0) as text) as whole,
        cast(coalesce(sum(
          case when instr(debit, '.') > 0
            then cast(substr(substr(debit, instr(debit, '.') + 1) || '00000000000', 1, 11) as int)
            else 0 end
        ), 0) as text) as part
      from AccountingLedgerEntry
      where substr(date, 1, 10) <= ? and coalesce(reverts, '') = ''`,
      [toDate]
    )) as LedgerStampRow[];
    return row;
  }

  static async getTotalCreditAndDebit(db: DatabaseCore) {
    return (await db.knex!.raw(`
    select 
	    account, 
      sum(cast(credit as real)) as totalCredit, 
      sum(cast(debit as real)) as totalDebit
    from AccountingLedgerEntry
    group by account
    `)) as unknown as TotalCreditAndDebit;
  }

  /**
   * The quantity in stock, all of it or between two moments, by calendar
   * date: up to and on `toDate`'s day, and after `fromDate`'s day. null: no
   * entries. Comparing moments refused a serial number received and shipped
   * on one day (issue 185).
   *
   * SQL sums what it can: an entry's stored text starts with its UTC date,
   * at most a day from its own, so only entries within a day of a bound are
   * read by day here (storedCalendarDate: a moment, or the plain day).
   */
  static async getStockQuantity(
    db: DatabaseCore,
    item: string,
    location?: string,
    fromDate?: string,
    toDate?: string,
    batch?: string,
    serialNumbers?: string[]
  ): Promise<number | null> {
    /* eslint-disable @typescript-eslint/no-floating-promises */
    const entries = () => {
      const query = db.knex!(ModelNameEnum.StockLedgerEntry).where(
        'item',
        item
      );
      if (location) {
        query.andWhere('location', location);
      }
      if (batch) {
        query.andWhere('batch', batch);
      }
      if (serialNumbers?.length) {
        query.andWhere('serialNumber', 'in', serialNumbers);
      }
      return query;
    };

    // The bounds are moments (a document's date, or now), never a stored day.
    const after = fromDate ? toCalendarDate(new Date(fromDate)) : null;
    const upTo = toDate ? toCalendarDate(new Date(toDate)) : null;
    const utcDate = 'substr(date, 1, 10)';

    const inside = entries().sum({ quantity: 'quantity' });
    const near = entries().select('date', 'quantity');
    if (after) {
      inside.andWhereRaw(`${utcDate} > ?`, [addDays(after, 1)]);
      near.andWhereRaw(`${utcDate} >= ?`, [addDays(after, -1)]);
    }
    if (upTo) {
      inside.andWhereRaw(`${utcDate} < ?`, [addDays(upTo, -1)]);
      near.andWhereRaw(`${utcDate} <= ?`, [addDays(upTo, 1)]);
    }

    const [{ quantity }] = (await inside) as { quantity: number | null }[];
    if (!after && !upTo) {
      return quantity;
    }

    near.andWhere((q) => {
      if (after) {
        q.orWhereRaw(`${utcDate} <= ?`, [addDays(after, 1)]);
      }
      if (upTo) {
        q.orWhereRaw(`${utcDate} >= ?`, [addDays(upTo, -1)]);
      }
    });
    let total = quantity;
    for (const r of (await near) as { date: string; quantity: number }[]) {
      const day = storedCalendarDate(r.date) ?? '';
      if ((!after || day > after) && (!upTo || day <= upTo)) {
        total = (total ?? 0) + Number(r.quantity);
      }
    }
    return total;
  }

  static async getReturnBalanceItemsQty(
    db: DatabaseCore,
    schemaName: ModelNameEnum,
    docName: string
  ): Promise<Record<string, ReturnDocItem> | undefined> {
    const returnDocNames = (
      await db.knex!(schemaName)
        .select('name')
        .where('returnAgainst', docName)
        .andWhere('submitted', true)
        .andWhere('cancelled', false)
    ).map((i: { name: string }) => i.name);

    if (!returnDocNames.length) {
      return;
    }

    const returnedItemsQuery = db.knex!(`${schemaName}Item`)
      .sum({ quantity: 'quantity' })
      .whereIn('parent', returnDocNames);

    const docItemsQuery = db.knex!(`${schemaName}Item`)
      .where('parent', docName)
      .sum({ quantity: 'quantity' });

    if (
      [ModelNameEnum.SalesInvoice, ModelNameEnum.PurchaseInvoice].includes(
        schemaName
      )
    ) {
      returnedItemsQuery.select('item', 'batch').groupBy('item', 'batch');
      docItemsQuery.select('name', 'item', 'batch').groupBy('item', 'batch');
    }

    if (
      [ModelNameEnum.Shipment, ModelNameEnum.PurchaseReceipt].includes(
        schemaName
      )
    ) {
      returnedItemsQuery
        .select('item', 'batch', 'serialNumber')
        .groupBy('item', 'batch', 'serialNumber');
      docItemsQuery
        .select('name', 'item', 'batch', 'serialNumber')
        .groupBy('item', 'batch', 'serialNumber');
    }

    const returnedItems = (await returnedItemsQuery) as DocItem[];
    if (!returnedItems.length) {
      return;
    }
    const docItems = (await docItemsQuery) as DocItem[];

    const docItemsMap = BespokeQueries.#getDocItemMap(docItems);
    const returnedItemsMap = BespokeQueries.#getDocItemMap(returnedItems);

    const returnBalanceItems = BespokeQueries.#getReturnBalanceItemQtyMap(
      docItemsMap,
      returnedItemsMap
    );
    return returnBalanceItems;
  }

  static #getDocItemMap(docItems: DocItem[]): Record<string, ReturnDocItem> {
    const docItemsMap: Record<string, ReturnDocItem> = {};
    const batchesMap:
      | Record<
          string,
          { quantity: number; serialNumbers?: string[] | undefined }
        >
      | undefined = {};

    for (const item of docItems) {
      if (!!docItemsMap[item.item]) {
        if (item.batch) {
          let serialNumbers: string[] | undefined;

          if (!docItemsMap[item.item].batches![item.batch]) {
            docItemsMap[item.item].batches![item.batch] = {
              quantity: item.quantity,
              serialNumbers,
            };
          } else {
            docItemsMap[item.item].batches![item.batch] = {
              quantity: (docItemsMap[item.item].batches![item.batch].quantity +=
                item.quantity),
              serialNumbers,
            };
          }
        } else {
          docItemsMap[item.item].quantity += item.quantity;
        }

        if (item.serialNumber) {
          const serialNumbers: string[] = [];

          if (docItemsMap[item.item].serialNumbers) {
            serialNumbers.push(...(docItemsMap[item.item].serialNumbers ?? []));
          }

          serialNumbers.push(...item.serialNumber.split('\n'));
          docItemsMap[item.item].serialNumbers = serialNumbers;
        }
        continue;
      }

      if (item.batch) {
        let serialNumbers: string[] | undefined = undefined;
        if (item.serialNumber) {
          serialNumbers = item.serialNumber.split('\n');
        }

        batchesMap[item.batch] = {
          serialNumbers,
          quantity: item.quantity,
        };
      }

      let serialNumbers: string[] | undefined = undefined;

      if (!item.batch && item.serialNumber) {
        serialNumbers = item.serialNumber.split('\n');
      }

      docItemsMap[item.item] = {
        serialNumbers,
        batches: batchesMap,
        quantity: item.quantity,
      };
    }
    return docItemsMap;
  }

  static #getReturnBalanceItemQtyMap(
    docItemsMap: Record<string, ReturnDocItem>,
    returnedItemsMap: Record<string, ReturnDocItem>
  ): Record<string, ReturnDocItem> {
    const returnBalanceItems: Record<string, ReturnDocItem> | undefined = {};
    const balanceBatchQtyMap:
      | Record<
          string,
          { quantity: number; serialNumbers: string[] | undefined }
        >
      | undefined = {};

    for (const row in docItemsMap) {
      const balanceSerialNumbersMap: string[] | undefined = [];
      let balanceQty = safeParseFloat(-docItemsMap[row].quantity);
      const docItem = docItemsMap[row];
      const returnedDocItem = returnedItemsMap[row];
      const docItemHasBatch = !!Object.keys(docItem.batches ?? {}).length;

      if (returnedItemsMap) {
        for (const item in returnedItemsMap) {
          if (docItemHasBatch && item !== row) {
            continue;
          }

          balanceQty = -(
            Math.abs(balanceQty) + returnedItemsMap[item].quantity
          );

          const returnedItem = returnedItemsMap[item];

          if (docItem.serialNumbers && returnedItem.serialNumbers) {
            for (const serialNumber of docItem.serialNumbers) {
              if (!returnedItem.serialNumbers.includes(serialNumber)) {
                balanceSerialNumbersMap.push(serialNumber);
              }
            }
          }
        }
      }

      if (docItemHasBatch && docItem.batches) {
        for (const batch in docItem.batches) {
          const docItemSerialNumbers = docItem.batches[batch].serialNumbers;
          const itemSerialNumbers = docItem.batches[batch].serialNumbers;
          let balanceSerialNumbers: string[] | undefined;

          if (docItemSerialNumbers && itemSerialNumbers) {
            balanceSerialNumbers = docItemSerialNumbers.filter(
              (serialNumber: string) =>
                itemSerialNumbers.indexOf(serialNumber) == -1
            );
          }

          const ItemQty = Math.abs(docItem.batches[batch].quantity);
          let balanceQty = safeParseFloat(-ItemQty);

          if (!returnedDocItem || !returnedDocItem?.batches) {
            continue;
          }

          const returnedItem = returnedDocItem?.batches[batch];

          if (!returnedItem) {
            balanceBatchQtyMap[batch] = {
              quantity: balanceQty,
              serialNumbers: balanceSerialNumbers,
            };
            continue;
          }

          balanceQty = -(
            Math.abs(safeParseFloat(-ItemQty)) -
            Math.abs(returnedDocItem.batches[batch].quantity)
          );

          balanceBatchQtyMap[batch] = {
            quantity: balanceQty,
            serialNumbers: balanceSerialNumbers,
          };
        }
      }

      returnBalanceItems[row] = {
        quantity: balanceQty,
        batches: balanceBatchQtyMap,
        serialNumbers: balanceSerialNumbersMap,
      };
    }

    return returnBalanceItems;
  }

  static async getPOSTransactedAmount(
    db: DatabaseCore,
    fromDate: Date,
    toDate: Date,
    lastShiftClosingDate?: Date
  ): Promise<Record<string, number> | undefined> {
    const invoicesQuery = db.knex!(ModelNameEnum.SalesInvoice)
      .select('name', 'returnAgainst')
      .where('isPOS', true)
      .andWhereBetween('date', [fromDate.toISOString(), toDate.toISOString()]);

    if (lastShiftClosingDate) {
      invoicesQuery.andWhere(
        'created',
        '>',
        lastShiftClosingDate.toISOString()
      );
    }

    const invoices = (await invoicesQuery) as {
      name: string;
      returnAgainst: string | null;
    }[];

    if (!invoices.length) {
      return;
    }

    const sinvNames = invoices.map((row) => row.name);
    const invoiceSignMap = invoices.reduce<Record<string, number>>(
      (map, inv) => {
        map[inv.name] = inv.returnAgainst ? -1 : 1;
        return map;
      },
      {}
    );

    const paymentEntryNames: string[] = (
      await db.knex!(ModelNameEnum.PaymentFor)
        .select('parent', 'referenceName')
        .whereIn('referenceName', sinvNames)
    ).map((doc: { parent: string }) => doc.parent);

    if (!paymentEntryNames.length) {
      return;
    }

    const groupedAmounts = (await db.knex!(ModelNameEnum.Payment)
      .select('paymentMethod', 'name')
      .whereIn('name', paymentEntryNames)
      .groupBy('paymentMethod', 'name')
      .sum({ amount: 'amount' })) as {
      paymentMethod: string;
      name: string;
      amount: number;
    }[];

    const transactedAmounts: Record<string, number> = {};

    for (const row of groupedAmounts) {
      const paymentRefs = (await db.knex!(ModelNameEnum.PaymentFor)
        .select('referenceName')
        .where('parent', row.name)) as { referenceName: string }[];

      for (const ref of paymentRefs) {
        const sign = invoiceSignMap[ref.referenceName] ?? 1;
        const signedAmount = Number(row.amount) * sign;

        transactedAmounts[row.paymentMethod] =
          (transactedAmounts[row.paymentMethod] ?? 0) + signedAmount;
      }
    }

    return transactedAmounts;
  }
}
