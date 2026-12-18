import { companyTodayDate } from 'models/companyTimeZone';
import { Fyo, t } from 'fyo';
import { validateLineUnits } from './unitConversions';
import {
  Action,
  DefaultMap,
  FiltersMap,
  FormulaMap,
  ListViewSettings,
} from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { getDocStatusListColumn, getLedgerLinkAction } from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { SerialNumber } from './SerialNumber';
import { StockMovementItem } from './StockMovementItem';
import { Transfer } from './Transfer';
import {
  canValidateSerialNumber,
  createBatch,
  generateBatchForItem,
  getSerialNumberFromDoc,
  updateSerialNumbers,
  validateBatch,
  validateSerialNumber,
} from './helpers';
import { MovementType, MovementTypeEnum } from './types';
import {
  documentLineValues,
  postedEntryValues,
  postingPreviewOf,
} from './valuation';
import { assertLineDimensions } from 'models/baseModels/CostCenter/dimensions';

export class StockMovement extends Transfer {
  name?: string;
  date?: Date;
  numberSeries?: string;
  movementType?: MovementType;
  items?: StockMovementItem[];
  amount?: Money;

  /**
   * Pacioli (#18, lead core2-task r7 item 3): a material receipt or issue
   * posts its stock value; a transfer and a manufacture post nothing (they
   * move value within stock in hand), though they are gated like any
   * posting.
   */
  override get isTransactional(): boolean {
    return true;
  }

  get isReceiptOrIssue(): boolean {
    return (
      this.movementType === MovementTypeEnum.MaterialReceipt ||
      this.movementType === MovementTypeEnum.MaterialIssue
    );
  }

  /**
   * The account a receipt or issue line posts against: its own, else the
   * Inventory Settings default for the movement type (stockReceiptAdjustment
   * or stockIssueAdjustment). Refused when neither is set, when it is a
   * group, or when it is stock in hand itself.
   */
  async lineAccount(row: StockMovementItem): Promise<string> {
    const receipt = this.movementType === MovementTypeEnum.MaterialReceipt;
    const setting = receipt ? 'stockReceiptAdjustment' : 'stockIssueAdjustment';
    const fromSetting = this.fyo.singles.InventorySettings?.[setting];
    const own: unknown = row.account;
    const account =
      (typeof own === 'string' && own ? own : undefined) ??
      (typeof fromSetting === 'string' && fromSetting
        ? fromSetting
        : undefined);
    const label = receipt
      ? 'Stock Receipt Adjustment'
      : 'Stock Issue Adjustment';
    if (!account) {
      throw new ValidationError(
        t`Row ${
          row.idx! + 1
        }: no account. Give the line an account, or set ${label} (${setting}) in Inventory Settings.`
      );
    }
    const acc = (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'isGroup'],
      filters: { name: account },
    })) as { name: string; isGroup?: unknown }[];
    if (!acc.length) {
      throw new ValidationError(
        t`Row ${row.idx! + 1}: account ${account} does not exist.`
      );
    }
    if (acc[0].isGroup) {
      throw new ValidationError(
        t`Row ${
          row.idx! + 1
        }: ${account} is a group account; give a leaf account.`
      );
    }
    if (account === this.fyo.singles.InventorySettings?.stockInHand) {
      throw new ValidationError(
        t`Row ${
          row.idx! + 1
        }: ${account} is the stock in hand account itself; give the account the stock comes from or goes to.`
      );
    }
    return account;
  }

  override async buildPosting(): Promise<LedgerPosting | null> {
    if (!this.isReceiptOrIssue) {
      return null;
    }
    const stockInHand = this.fyo.singles.InventorySettings?.stockInHand;
    if (!stockInHand) {
      throw new ValidationError(
        t`Stock In Hand account not set in Inventory Settings.`
      );
    }
    const receipt = this.movementType === MovementTypeEnum.MaterialReceipt;
    const rows = this.items ?? [];
    const zero = this.fyo.pesa(0);
    let values: (Money | null)[];
    const posted = await postedEntryValues(this);
    if (posted.complete && rows.length === 1) {
      values = [receipt ? posted.inward : posted.outward];
    } else if (posted.complete) {
      values = await this.postedLineValues(receipt);
    } else {
      const lineValues =
        this._lineValues ??
        (await documentLineValues(this, this._getTransferDetails()));
      values = lineValues.map((v) => (receipt ? v.in : v.out));
    }
    const posting = new LedgerPosting(this, this.fyo);
    for (const [i, row] of rows.entries()) {
      const amount = values[i] ?? zero;
      if (amount.isZero()) {
        continue;
      }
      const account = await this.lineAccount(row);
      // #42 P2: the line's cost centre and project, on its adjustment row
      // (an income or expense account; stock in hand never carries them).
      const dims = { costCenter: row.costCenter, project: row.project };
      if (receipt) {
        await posting.debit(String(stockInHand), amount);
        await posting.credit(account, amount, undefined, undefined, dims);
      } else {
        await posting.debit(account, amount, undefined, undefined, dims);
        await posting.credit(String(stockInHand), amount);
      }
    }
    return posting;
  }

  /**
   * A posted movement's values per line, read back from its stored entries
   * in line order (a cancel reverses exactly what was posted).
   */
  async postedLineValues(receipt: boolean): Promise<(Money | null)[]> {
    const entries = (await this.fyo.db.getAllRaw(
      ModelNameEnum.StockLedgerEntry,
      {
        fields: ['item', 'location', 'batch', 'quantity', 'value', 'name'],
        filters: { referenceType: this.schemaName, referenceName: this.name! },
        orderBy: 'name',
        order: 'asc',
      }
    )) as Record<string, unknown>[];
    const used = new Set<number>();
    return (this.items ?? []).map((row) => {
      const location = receipt ? row.toLocation : row.fromLocation;
      let total: Money | null = null;
      entries.forEach((e, j) => {
        if (
          used.has(j) ||
          e.item !== row.item ||
          e.location !== location ||
          ((e.batch as string) || '') !== (row.batch || '')
        ) {
          return;
        }
        if (total && !row.serialNumber) {
          return;
        }
        used.add(j);
        total = (total ?? this.fyo.pesa(0)).add(
          this.fyo.pesa(String(e.value ?? 0)).abs()
        );
      });
      return total;
    });
  }

  formulas: FormulaMap = {
    // Pacioli (#18, verifier-2 r20): what this document will post, signed by
    // its approval (models/inventory/valuation.ts postingPreviewOf). Posted,
    // it keeps what it posted.
    postingPreview: {
      formula: async () => {
        if ((this.submitted || this.cancelled) && !this._lineValues) {
          return this.postingPreview as string | undefined;
        }
        return await postingPreviewOf(this);
      },
    },
    amount: {
      formula: () => {
        return this.items?.reduce(
          (acc, item) => acc.add(item.amount ?? 0),
          this.fyo.pesa(0)
        );
      },
      dependsOn: ['items'],
    },
  };

  async validate() {
    await super.validate();
    await validateLineUnits(this);
    // #42 P2: the lines' cost centres and projects.
    await assertLineDimensions(this);
    this.validateManufacture();
    await validateBatch(this);
    await validateSerialNumber(this);
    await validateSerialNumberStatus(this);
  }

  async afterSubmit(): Promise<void> {
    await super.afterSubmit();
    await updateSerialNumbers(this, false);
  }

  async beforeSubmit(): Promise<void> {
    this.assertOneWay();
    await super.beforeSubmit();

    const batchesToCreate: { item: string; batch: string }[] = [];

    for (const item of this.items ?? []) {
      if (!item.item || !item.batch) {
        continue;
      }

      const hasBatch = await this.fyo.getValue(
        ModelNameEnum.Item,
        item.item,
        'hasBatch'
      );

      if (hasBatch) {
        const batchExists = await this.fyo.db.exists(
          ModelNameEnum.Batch,
          item.batch
        );

        if (!batchExists) {
          batchesToCreate.push({
            item: item.item,
            batch: item.batch,
          });
        }
      }
    }

    for (const { item, batch } of batchesToCreate) {
      await createBatch(this.fyo, item, batch);
    }
  }

  async afterCancel(): Promise<void> {
    await super.afterCancel();
    await updateSerialNumbers(this, true);
  }

  /**
   * A material issue takes goods out of the company's stock, a receipt brings
   * them in. With the other location set on a line as well, the goods only
   * moved from one to the other, while the ledger took their value off stock
   * in hand, or added it: the two no longer agreed. Refused at posting only;
   * documents posted before stay as they are.
   */
  assertOneWay() {
    for (const [i, row] of (this.items ?? []).entries()) {
      const line = i + 1;
      const item = row.item ?? '';
      if (row.isIssue && row.toLocation) {
        throw new ValidationError(
          t`Line ${line} (${item}) is a material issue with a To location, ${row.toLocation}. An issue takes goods out of stock. Clear the To location, or use a material transfer to move them there.`
        );
      }
      if (row.isReceipt && row.fromLocation) {
        throw new ValidationError(
          t`Line ${line} (${item}) is a material receipt with a From location, ${row.fromLocation}. A receipt brings new goods into stock. Clear the From location, or use a material transfer to move them from there.`
        );
      }
    }
  }

  validateManufacture() {
    if (this.movementType !== MovementTypeEnum.Manufacture) {
      return;
    }

    const hasFrom = this.items?.findIndex((f) => f.fromLocation) !== -1;
    const hasTo = this.items?.findIndex((f) => f.toLocation) !== -1;

    if (!hasFrom) {
      throw new ValidationError(this.fyo.t`Item with From location not found`);
    }

    if (!hasTo) {
      throw new ValidationError(this.fyo.t`Item with To location not found`);
    }
  }

  static filters: FiltersMap = {
    numberSeries: () => ({ referenceType: ModelNameEnum.StockMovement }),
  };

  static defaults: DefaultMap = {
    date: (doc) => companyTodayDate(doc.fyo),
  };

  static getListViewSettings(fyo: Fyo): ListViewSettings {
    const movementTypeMap = {
      [MovementTypeEnum.MaterialIssue]: fyo.t`Material Issue`,
      [MovementTypeEnum.MaterialReceipt]: fyo.t`Material Receipt`,
      [MovementTypeEnum.MaterialTransfer]: fyo.t`Material Transfer`,
      [MovementTypeEnum.Manufacture]: fyo.t`Manufacture`,
    };

    return {
      columns: [
        'name',
        getDocStatusListColumn(),
        'date',
        {
          label: fyo.t`Movement Type`,
          fieldname: 'movementType',
          fieldtype: 'Select',
          display(value): string {
            return movementTypeMap[value as MovementTypeEnum] ?? '';
          },
        },
      ],
    };
  }

  _getTransferDetails() {
    return (this.items ?? []).map((row) => ({
      item: row.item!,
      rate: row.rate!,
      quantity: row.quantity!,
      batch: row.batch ?? undefined,
      serialNumber: row.serialNumber ?? undefined,
      fromLocation: row.fromLocation ?? undefined,
      toLocation: row.toLocation ?? undefined,
    }));
  }

  static getActions(fyo: Fyo): Action[] {
    return [getLedgerLinkAction(fyo, true)];
  }

  async addItem(name: string) {
    const itemDoc = await this.fyo.doc.getDoc(ModelNameEnum.Item, name);
    if (!itemDoc) {
      throw new ValidationError(t`Item ${name} not found`);
    }

    let batch: string | null | undefined =
      (itemDoc.defaultBatch as string | null | undefined) ?? null;

    if (
      this.movementType === MovementTypeEnum.MaterialReceipt &&
      itemDoc.hasBatch &&
      !batch
    ) {
      batch = await generateBatchForItem(this.fyo, name);
    }

    const item = {
      name: itemDoc.name,
      batch,
    };

    if (item.batch) {
      const batchDoc = await this.fyo.doc.getDoc(
        ModelNameEnum.Batch,
        item.batch
      );
      if (batchDoc && batchDoc.item !== name) {
        throw new ValidationError(
          t`Batch ${item.batch} does not belong to Item ${name}`
        );
      }
    }

    return item;
  }
}

async function validateSerialNumberStatus(doc: StockMovement) {
  if (doc.isCancelled) {
    return;
  }

  for (const { serialNumber, item } of getSerialNumberFromDoc(doc)) {
    const cannotValidate = !(await canValidateSerialNumber(item, serialNumber));
    if (cannotValidate) {
      continue;
    }

    const snDoc = await doc.fyo.doc.getDoc(
      ModelNameEnum.SerialNumber,
      serialNumber
    );

    if (!(snDoc instanceof SerialNumber)) {
      continue;
    }

    const status = snDoc.status ?? 'Inactive';

    if (doc.movementType === 'MaterialReceipt' && status !== 'Inactive') {
      throw new ValidationError(
        t`Non Inactive Serial Number ${serialNumber} cannot be used for Material Receipt`
      );
    }

    if (doc.movementType === 'MaterialIssue' && status !== 'Active') {
      throw new ValidationError(
        t`Non Active Serial Number ${serialNumber} cannot be used for Material Issue`
      );
    }

    if (doc.movementType === 'MaterialTransfer' && status !== 'Active') {
      throw new ValidationError(
        t`Non Active Serial Number ${serialNumber} cannot be used for Material Transfer`
      );
    }

    if (item.fromLocation && status !== 'Active') {
      throw new ValidationError(
        t`Non Active Serial Number ${serialNumber} cannot be used as Manufacture raw material`
      );
    }
  }
}
