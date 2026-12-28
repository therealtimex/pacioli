import type {
  LedgerChecked,
  RowOfValues,
  valuesOf,
} from 'backend/database/ledgerCheck';
import type { Asked, LedgerEnd } from 'backend/database/ledgerEnd';
import type { LedgerHistory, OwnerAct } from 'backend/database/ledgerRecord';
import { SingleValue } from 'backend/database/types';
import { Fyo } from 'fyo';
import { DatabaseDemux } from 'fyo/demux/db';
import { ValueError } from 'fyo/utils/errors';
import Observable from 'fyo/utils/observable';
import { translateSchema } from 'fyo/utils/translation';
import { Field, RawValue, SchemaMap } from 'schemas/types';
import { getMapFromList } from 'utils';
import {
  Cashflow,
  DatabaseBase,
  DatabaseDemuxBase,
  GetAllOptions,
  IncomeExpense,
  LedgerStampRow,
  QueryFilter,
  TopExpenses,
  TotalCreditAndDebit,
  TotalOutstanding,
} from 'utils/db/types';
import { isFileBusy } from 'utils/sqlError';
import { schemaTranslateables } from 'utils/translationHelpers';
import { LanguageMap } from 'utils/types';
import { Converter } from './converter';
import {
  DatabaseDemuxConstructor,
  DocValue,
  DocValueMap,
  RawValueMap,
} from './types';
import { ReturnDocItem } from 'models/inventory/types';
import { Money } from 'pesa';

type FieldMap = Record<string, Record<string, Field>>;

/** What `updateIfStill` may set, and nothing else. */
const IF_STILL: Record<string, string[]> = {
  SignInUser: ['isTemporary', 'secretHash'],
  TillCashier: ['tokenDigest'],
};

export class DatabaseHandler extends DatabaseBase {
  /** Pacioli (#401): whether this code may touch the file (server/oneQueue.ts). */
  static touching: ((fyo: Fyo, what: string) => void) | null = null;
  /** Issue 303: what a statement waits for first, if anything. */
  static pausing: (() => Promise<void> | undefined) | null = null;
  /**
   * Issue 284: told after each write to a table, with the row or its name if
   * there is one. `table` null: another program was using the file.
   */
  static written:
    | ((fyo: Fyo, table: string | null, row?: unknown) => void)
    | null = null;

  /* eslint-disable @typescript-eslint/no-floating-promises */
  #fyo: Fyo;
  converter: Converter;
  #demux: DatabaseDemuxBase;
  dbPath?: string;
  #schemaMap: SchemaMap = {};
  #fieldMap: FieldMap = {};
  observer: Observable<never> = new Observable();
  /**
   * Pacioli (issue 371): counts up at each write's start and end, so whoever
   * keeps what they read can tell that it may be old. Every method here that
   * changes rows goes through `#write` or counts itself
   * (testReadOnce371.spec.ts names them).
   */
  writes = 0;
  /** Issue 378: `writes`, by the table written to (`writesTo`). */
  #writesOf = new Map<string, number>();
  #rollbacks = 0;

  /**
   * Issue 378: `writes` for one table: raised at the start and end of each
   * write to it, and of each rollback, which may undo a write to any table.
   * A child table's rows are written under their parent's name.
   */
  writesTo(schemaName: string): number {
    return (this.#writesOf.get(schemaName) ?? 0) + this.#rollbacks;
  }

  #countWrite(schemaName: unknown) {
    this.writes++;
    const table = String(schemaName);
    this.#writesOf.set(table, (this.#writesOf.get(table) ?? 0) + 1);
  }

  constructor(fyo: Fyo, Demux?: DatabaseDemuxConstructor) {
    super();
    this.#fyo = fyo;
    this.converter = new Converter(this, this.#fyo);

    if (Demux !== undefined) {
      this.#demux = new Demux(fyo.isElectron);
    } else {
      this.#demux = new DatabaseDemux(fyo.isElectron);
    }
  }

  get schemaMap(): Readonly<SchemaMap> {
    return this.#schemaMap;
  }

  get fieldMap(): Readonly<FieldMap> {
    return this.#fieldMap;
  }

  get isConnected() {
    return !!this.dbPath;
  }

  async createNewDatabase(dbPath: string, countryCode: string) {
    countryCode = await this.#demux.createNewDatabase(dbPath, countryCode);
    await this.init();
    this.dbPath = dbPath;
    return countryCode;
  }

  async connectToDatabase(dbPath: string, countryCode?: string) {
    countryCode = await this.#demux.connectToDatabase(dbPath, countryCode);
    await this.init();
    this.dbPath = dbPath;
    return countryCode;
  }

  async init() {
    this.#schemaMap = await this.#demux.getSchemaMap();
    this.#setFieldMap();
    this.observer = new Observable();
  }

  async translateSchemaMap(languageMap?: LanguageMap) {
    if (languageMap) {
      translateSchema(this.#schemaMap, languageMap, schemaTranslateables);
    } else {
      this.#schemaMap = await this.#demux.getSchemaMap();
      this.#setFieldMap();
    }
  }

  async purgeCache() {
    await this.close();
    this.dbPath = undefined;
    this.#schemaMap = {};
    this.#fieldMap = {};
  }

  /**
   * Pacioli (Spike 04 / WP1.6): a model may refuse writes to its table
   * (`static guardWrite`). AccountingLedgerEntry uses this to accept only
   * writes that carry a ledger permit (models/posting/ledgerGuard.ts).
   */
  #guardWrite(
    op: 'insert' | 'update' | 'rename' | 'delete' | 'deleteAll',
    schemaName: string,
    payload: unknown,
    permit?: unknown
  ) {
    const model = this.#fyo.doc?.models?.[schemaName] as
      | {
          guardWrite?: (
            op: string,
            payload: unknown,
            permit?: unknown,
            company?: unknown
          ) => void;
        }
      | undefined;
    // #46: the company it writes to, so a ledger permit issued for another
    // company (several in one process) is refused.
    DatabaseHandler.touching?.(this.#fyo, `${op} ${schemaName}`);
    model?.guardWrite?.(op, payload, permit, this.#fyo);
  }

  /**
   * Issue 303: every statement on the open file goes through one of these two,
   * so `touching` sees them all. It is asked again after a wait: the act that
   * the statement is part of may have ended.
   */
  #ask(...args: Parameters<DatabaseDemuxBase['call']>): Promise<unknown> {
    const call = () => this.#demux.call(...args);
    return this.#entered(`${args[0]} ${String(args[1] ?? '')}`, call);
  }

  #askBespoke(
    ...args: Parameters<DatabaseDemuxBase['callBespoke']>
  ): Promise<unknown> {
    return this.#entered(args[0], () => this.#demux.callBespoke(...args));
  }

  async #entered(what: string, call: () => Promise<unknown>): Promise<unknown> {
    DatabaseHandler.touching?.(this.#fyo, what);
    const wait = DatabaseHandler.pausing?.();
    if (wait) {
      await wait;
      DatabaseHandler.touching?.(this.#fyo, what);
    }
    try {
      return await call();
    } catch (error) {
      if (isFileBusy(error)) DatabaseHandler.written?.(this.#fyo, null);
      throw error;
    }
  }

  async #write(
    method: 'insert' | 'rename' | 'update' | 'delete' | 'deleteAll',
    ...args: unknown[]
  ): Promise<unknown> {
    return this.#counted(
      args[0],
      () => this.#ask(method, ...args),
      method === 'rename' ? undefined : args[1]
    );
  }

  async #counted(
    schemaName: unknown,
    write: () => Promise<unknown>,
    row?: unknown
  ): Promise<unknown> {
    this.#countWrite(schemaName);
    try {
      return await write();
    } finally {
      this.#countWrite(schemaName);
      DatabaseHandler.written?.(this.#fyo, String(schemaName), row);
    }
  }

  async insert(
    schemaName: string,
    docValueMap: DocValueMap
  ): Promise<DocValueMap> {
    this.#guardWrite('insert', schemaName, docValueMap);
    let rawValueMap = this.converter.toRawValueMap(
      schemaName,
      docValueMap
    ) as RawValueMap;
    rawValueMap = (await this.#write(
      'insert',
      schemaName,
      rawValueMap
    )) as RawValueMap;
    this.observer.trigger(`insert:${schemaName}`, docValueMap);
    return this.converter.toDocValueMap(schemaName, rawValueMap) as DocValueMap;
  }

  // Read
  async get(
    schemaName: string,
    name: string,
    fields?: string | string[]
  ): Promise<DocValueMap> {
    const rawValueMap = (await this.#ask(
      'get',
      schemaName,
      name,
      fields
    )) as RawValueMap;
    this.observer.trigger(`get:${schemaName}`, { name, fields });
    return this.converter.toDocValueMap(schemaName, rawValueMap) as DocValueMap;
  }

  async getAll(
    schemaName: string,
    options: GetAllOptions = {}
  ): Promise<DocValueMap[]> {
    const rawValueMap = await this.#getAll(schemaName, options);

    this.observer.trigger(`getAll:${schemaName}`, options);
    return this.converter.toDocValueMap(
      schemaName,
      rawValueMap
    ) as DocValueMap[];
  }

  async getAllRaw(
    schemaName: string,
    options: GetAllOptions = {}
  ): Promise<RawValueMap[]> {
    const all = await this.#getAll(schemaName, options);

    this.observer.trigger(`getAllRaw:${schemaName}`, options);
    return all;
  }

  async getSingleValues(
    ...fieldnames: ({ fieldname: string; parent?: string } | string)[]
  ): Promise<SingleValue<DocValue>> {
    const rawSingleValue = (await this.#ask(
      'getSingleValues',
      ...fieldnames
    )) as SingleValue<RawValue>;

    const docSingleValue: SingleValue<DocValue> = [];
    for (const sv of rawSingleValue) {
      const field = this.fieldMap[sv.parent][sv.fieldname];
      const value = Converter.toDocValue(sv.value, field, this.#fyo);

      docSingleValue.push({
        value,
        parent: sv.parent,
        fieldname: sv.fieldname,
      });
    }

    this.observer.trigger(`getSingleValues`, fieldnames);
    return docSingleValue;
  }

  async count(
    schemaName: string,
    options: GetAllOptions = {}
  ): Promise<number> {
    const rawValueMap = await this.#getAll(schemaName, options);
    const count = rawValueMap.length;

    this.observer.trigger(`count:${schemaName}`, options);
    return count;
  }

  // Update
  async rename(
    schemaName: string,
    oldName: string,
    newName: string,
    permit?: unknown
  ): Promise<void> {
    this.#guardWrite('rename', schemaName, { oldName, newName }, permit);
    await this.#write('rename', schemaName, oldName, newName);

    this.observer.trigger(`rename:${schemaName}`, { oldName, newName });
  }

  async update(schemaName: string, docValueMap: DocValueMap): Promise<void> {
    this.#guardWrite('update', schemaName, docValueMap);
    const rawValueMap = this.converter.toRawValueMap(schemaName, docValueMap);
    await this.#write('update', schemaName, rawValueMap);

    this.observer.trigger(`update:${schemaName}`, docValueMap);
  }

  /**
   * Issue 360: a field that goes one way: a text from empty to a value, once
   * (a passkey is revoked, a challenge is used, a change is decided), a
   * number only up (how often a passkey signed). The model names it, with the
   * fields that are set beside it (`static oneWay`), and its guard refuses
   * them in an ordinary update, which can't see the row that it changes.
   * False: the row says as much or more already (a count: the same one too),
   * and nothing was written.
   */
  async updateOneWay(
    schemaName: string,
    name: string,
    field: string,
    values: Record<string, string | number>
  ): Promise<boolean> {
    const model = this.#fyo.doc?.models?.[schemaName] as
      | { oneWay?: Record<string, string[]> }
      | undefined;
    const beside = model?.oneWay?.[field];
    const other = Object.keys(values).filter(
      (f) => f !== field && !beside?.includes(f)
    );
    if (!beside || other.length || !values[field])
      throw new ValueError(
        `${schemaName}.${[field, ...other].join(', ')}: isn't set this way`
      );
    const rows = await this.#counted(schemaName, () =>
      this.#askBespoke('updateOneWay', schemaName, name, field, values)
    );
    if (rows !== 1) return false;
    this.observer.trigger(`update:${schemaName}`, { name, ...values });
    return true;
  }

  /**
   * Issue 414: changes a row only if it still is as it was read: of two at
   * once, one. For the users' own tables alone, whose rows are signed again in
   * the same transaction. Past the model's guard, so it names what it sets.
   * False: the row is another by now, and nothing was written.
   */
  async updateIfStill(
    schemaName: string,
    where: { name: string } & Record<string, string | number>,
    values: Record<string, string | number>
  ): Promise<boolean> {
    const may = IF_STILL[schemaName] ?? [];
    const other = Object.keys(values).filter((f) => !may.includes(f));
    if (other.length || Object.keys(where).length < 2)
      throw new ValueError(
        `${schemaName}.${other.join(', ')}: isn't set this way`
      );
    const rows = await this.#counted(schemaName, () =>
      this.#askBespoke('updateIfStill', schemaName, where, values)
    );
    if (rows !== 1) return false;
    this.observer.trigger(`update:${schemaName}`, {
      name: where.name,
      ...values,
    });
    return true;
  }

  // Delete
  async delete(
    schemaName: string,
    name: string,
    permit?: unknown
  ): Promise<void> {
    this.#guardWrite('delete', schemaName, { name }, permit);
    await this.#write('delete', schemaName, name);

    this.observer.trigger(`delete:${schemaName}`, name);
  }

  async deleteAll(
    schemaName: string,
    filters: QueryFilter,
    permit?: unknown
  ): Promise<number> {
    this.#guardWrite('deleteAll', schemaName, { filters }, permit);
    const count = (await this.#write(
      'deleteAll',
      schemaName,
      filters
    )) as number;

    this.observer.trigger(`deleteAll:${schemaName}`, filters);
    return count;
  }

  // Other
  async exists(schemaName: string, name?: string): Promise<boolean> {
    const doesExist = (await this.#ask('exists', schemaName, name)) as boolean;

    this.observer.trigger(`exists:${schemaName}`, name);
    return doesExist;
  }

  async close(): Promise<void> {
    await this.#demux.call('close');
  }

  /**
   * Bespoke function
   *
   * These are functions to run custom queries that are too complex for
   * DatabaseCore and require use of knex or raw queries. The output
   * of these is not converted to DocValue and is used as is (RawValue).
   *
   * The query logic for these is in backend/database/bespoke.ts
   */

  /** Pacioli (Spike 06 core-task r3): see models/dbTransaction.ts. */
  async savepoint(name: string): Promise<void> {
    DatabaseHandler.touching?.(this.#fyo, 'a transaction');
    try {
      await this.#askBespoke('savepoint', name);
    } catch (error) {
      // One that was still open was undone (backend/database/transactionEnd.ts).
      this.writes++;
      this.#rollbacks++;
      throw error;
    }
  }

  async releaseSavepoint(name: string): Promise<void> {
    await this.#askBespoke('releaseSavepoint', name);
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    this.writes++;
    this.#rollbacks++;
    try {
      await this.#askBespoke('rollbackToSavepoint', name);
    } finally {
      this.writes++;
      this.#rollbacks++;
    }
  }

  /**
   * Issue 361: the owner's act on the record of the ledger and stock rows
   * (agent-tools/ledgerRecordActs.ts), the check against it, and what it found.
   */
  async beforeLedgerAct(): Promise<void> {
    await this.#askBespoke('beforeLedgerAct');
  }
  async ledgerAct(act: OwnerAct, reason: string): Promise<string> {
    return (await this.#askBespoke('ledgerAct', act, reason)) as string;
  }
  async ledgerSteps(
    wait = true,
    writes = true
  ): Promise<Generator<boolean, LedgerChecked>> {
    return (await this.#askBespoke('ledgerSteps', wait, writes)) as Generator<
      boolean,
      LedgerChecked
    >;
  }
  /** For the owner's own page alone (ledgerCheck.ts, `valuesOf`). */
  async ledgerValues(of: RowOfValues): Promise<ReturnType<typeof valuesOf>> {
    return (await this.#askBespoke('ledgerValues', of)) as ReturnType<
      typeof valuesOf
    >;
  }
  async ledgerNames(
    of: { table: string; id: string }[]
  ): Promise<(string | null)[]> {
    return (await this.#askBespoke('ledgerNames', of)) as (string | null)[];
  }
  async ledgerHistory(): Promise<LedgerHistory> {
    return (await this.#askBespoke('ledgerHistory')) as LedgerHistory;
  }
  async hasLedgerRecord(): Promise<boolean> {
    return (await this.#askBespoke('hasLedgerRecord')) as boolean;
  }
  async ledgerSays(what: string): Promise<void> {
    await this.#askBespoke('ledgerSays', what);
  }
  async ledgerEnd(asked: Asked[]): Promise<LedgerEnd | null> {
    return (await this.#askBespoke('ledgerEnd', asked)) as LedgerEnd | null;
  }
  async lastLedgerLink(): Promise<number | null> {
    return (await this.#askBespoke('lastLedgerLink')) as number | null;
  }
  /** Rows written since the file was opened, also what was undone since. */
  async rowsWritten(): Promise<number> {
    return (await this.#askBespoke('rowsWritten')) as number;
  }
  async quickCheck(table: string): Promise<string | null> {
    return (await this.#askBespoke('quickCheck', table)) as string | null;
  }
  async tablesOfFile(): Promise<string[]> {
    return (await this.#askBespoke('tablesOfFile')) as string[];
  }
  async ledgerChecked(result: string): Promise<void> {
    await this.#askBespoke('ledgerChecked', result);
  }

  /** Issue 310: what writes free is overwritten in the file, until off again. */
  async overwriteFreed(on: boolean): Promise<void> {
    await this.#askBespoke('overwriteFreed', on);
  }

  /** Issue 310: something went from these tables: also from their bytes. */
  async writeAnew(tables: string[]): Promise<void> {
    await this.#askBespoke('writeAnew', tables);
  }

  /** Issue 234 round 2: the what-if marker's rows, on this connection. */
  async readWhatIfMarker(): Promise<Record<string, unknown>[]> {
    return (await this.#askBespoke('readWhatIfMarker')) as Record<
      string,
      unknown
    >[];
  }

  async getLastInserted(schemaName: string): Promise<number> {
    if (this.schemaMap[schemaName]?.naming !== 'autoincrement') {
      throw new ValueError(
        `invalid schema, ${schemaName} does not have autoincrement naming`
      );
    }

    return (await this.#askBespoke('getLastInserted', schemaName)) as number;
  }

  async getTopExpenses(fromDate: string, toDate: string): Promise<TopExpenses> {
    return (await this.#askBespoke(
      'getTopExpenses',
      fromDate,
      toDate
    )) as TopExpenses;
  }

  async getTotalOutstanding(
    schemaName: string,
    fromDate: string,
    toDate: string
  ): Promise<TotalOutstanding> {
    return (await this.#askBespoke(
      'getTotalOutstanding',
      schemaName,
      fromDate,
      toDate
    )) as TotalOutstanding;
  }

  async getCashflow(fromDate: string, toDate: string): Promise<Cashflow> {
    return (await this.#askBespoke(
      'getCashflow',
      fromDate,
      toDate
    )) as Cashflow;
  }

  async getIncomeAndExpenses(
    fromDate: string,
    toDate: string
  ): Promise<IncomeExpense> {
    return (await this.#askBespoke(
      'getIncomeAndExpenses',
      fromDate,
      toDate
    )) as IncomeExpense;
  }

  async getLedgerStamp(toDate: string): Promise<LedgerStampRow> {
    return (await this.#askBespoke('getLedgerStamp', toDate)) as LedgerStampRow;
  }

  async getTotalCreditAndDebit(): Promise<TotalCreditAndDebit[]> {
    return (await this.#askBespoke(
      'getTotalCreditAndDebit'
    )) as TotalCreditAndDebit[];
  }

  async getStockQuantity(
    item: string,
    location?: string,
    fromDate?: string,
    toDate?: string,
    batch?: string,
    serialNumbers?: string[]
  ): Promise<number | null> {
    return (await this.#askBespoke(
      'getStockQuantity',
      item,
      location,
      fromDate,
      toDate,
      batch,
      serialNumbers
    )) as number | null;
  }

  async getReturnBalanceItemsQty(
    schemaName: string,
    docName: string
  ): Promise<Record<string, ReturnDocItem> | undefined> {
    return (await this.#askBespoke(
      'getReturnBalanceItemsQty',
      schemaName,
      docName
    )) as Promise<Record<string, ReturnDocItem> | undefined>;
  }

  async getPOSTransactedAmount(
    fromDate: Date,
    toDate: Date,
    lastShiftClosingDate?: Date
  ): Promise<Record<string, Money> | undefined> {
    return (await this.#askBespoke(
      'getPOSTransactedAmount',
      fromDate,
      toDate,
      lastShiftClosingDate
    )) as Promise<Record<string, Money> | undefined>;
  }

  /**
   * Internal methods
   */
  async #getAll(
    schemaName: string,
    options: GetAllOptions = {}
  ): Promise<RawValueMap[]> {
    return (await this.#ask('getAll', schemaName, options)) as RawValueMap[];
  }

  #setFieldMap() {
    this.#fieldMap = Object.values(this.schemaMap).reduce((acc, sch) => {
      if (!sch?.name) {
        return acc;
      }

      acc[sch?.name] = getMapFromList(sch?.fields, 'fieldname');
      return acc;
    }, {} as FieldMap);
  }
}
