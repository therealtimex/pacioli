/**
 * Pacioli (#47): an order line. The quantity is in the item's stock unit
 * (#51): `transferQuantity` in `transferUnit` × `unitConversionFactor`, as
 * on an invoice line. The rate is per stock unit; the amount is rate ×
 * quantity, rounded to the order currency's minor unit.
 */
import { DocValue, DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { DefaultMap, FormulaMap, ValidationMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { safeParseFloat } from 'utils';
import type { Order } from './Order';

export abstract class OrderItem extends Doc {
  item?: string;
  /** #42: the line's cost centre and project. */
  costCenter?: string | null;
  project?: string | null;
  description?: string;
  transferUnit?: string;
  transferQuantity?: number;
  unit?: string;
  quantity?: number;
  unitConversionFactor?: number;
  rate?: Money;
  tax?: string;
  amount?: Money;

  /**
   * Whether the line was given a rate, so that 0.00 is a price and not a rate
   * still to fill from the item. `declare`: the constructor sets it, and a
   * field here would be reset after that.
   */
  declare _rateGiven?: boolean;

  override _setValuesWithoutChecks(data: DocValueMap, convert: boolean) {
    super._setValuesWithoutChecks(data, convert);
    if (data.rate !== undefined && data.rate !== null) {
      this._rateGiven = true;
    }
  }

  override async set(
    fieldname: string | DocValueMap,
    value?: DocValue | Doc[] | DocValueMap[],
    retriggerChildDocApplyChange = false
  ): Promise<boolean> {
    if (fieldname !== 'rate') {
      return super.set(fieldname, value, retriggerChildDocApplyChange);
    }
    // Set before: the formulas run inside set. A set that is refused (a
    // blank rate is required; it throws) leaves the line as it was, given or
    // not. One that changes nothing (false) still gives the rate: 0.00 set
    // on a line that reads 0.00 is a price.
    const before = this._rateGiven;
    this._rateGiven = value !== undefined && value !== null;
    try {
      return await super.set(fieldname, value, retriggerChildDocApplyChange);
    } catch (err) {
      this._rateGiven = before;
      throw err;
    }
  }

  get order() {
    return this.parentdoc as Order | undefined;
  }

  // Issue 190: not the schema's "Unit". A line that names no unit is in its
  // item's own (the formula below); on an item kept in Kg the default had no
  // conversion, so the line was saved with a quantity of 0.
  static defaults: DefaultMap = { transferUnit: () => undefined };

  // No `dependsOn`: fyo re-applies a child's formula without it on every
  // pass. `quantity` and `amount` always compute; `rate` and `tax` fill from
  // the item only on a line never saved and only while unset, so a deliberate
  // zero rate (free goods) or a cleared tax on a saved line stays.
  // Issue 190: so do a saved line's unit and factor, until its own item or
  // unit is changed. A conversion changed on the item since (set_item_units
  // says drafts already made keep their quantities) doesn't reach it. A
  // factor of 0 is no factor: it is worked out again.
  formulas: FormulaMap = {
    unit: {
      formula: async (fieldname) =>
        this.inserted && fieldname !== 'item' && this.unit
          ? this.unit
          : this.item
          ? ((await this.fyo.getValue(
              ModelNameEnum.Item,
              this.item,
              'unit'
            )) as string)
          : this.unit,
    },
    transferUnit: {
      // A new item on the line: the old item's unit may not be its own.
      formula: (fieldname) =>
        fieldname === 'item' ? this.unit : this.transferUnit || this.unit,
    },
    unitConversionFactor: {
      formula: async (fieldname) => {
        if (
          !this.item ||
          !this.transferUnit ||
          this.transferUnit === this.unit
        ) {
          return 1;
        }
        const stored = Number(this.unitConversionFactor ?? 0);
        if (
          this.inserted &&
          fieldname !== 'item' &&
          fieldname !== 'transferUnit' &&
          stored > 0
        ) {
          return stored;
        }
        const rows = await this.fyo.db.getAll(ModelNameEnum.UOMConversionItem, {
          fields: ['conversionFactor'],
          filters: { parent: this.item, uom: this.transferUnit },
        });
        return safeParseFloat(rows[0]?.conversionFactor ?? 0);
      },
    },
    quantity: {
      formula: () =>
        safeParseFloat(
          (this.transferQuantity ?? 0) * (this.unitConversionFactor ?? 1)
        ),
    },
    rate: {
      formula: async () => {
        if (!this.notInserted || !this.item || this._rateGiven) {
          return this.rate;
        }
        if (this.rate && !this.rate.isZero()) {
          return this.rate;
        }
        return (await this.fyo.getValue(
          ModelNameEnum.Item,
          this.item,
          'rate'
        )) as Money;
      },
    },
    tax: {
      formula: async () => {
        if (!this.notInserted || !this.item || this.tax) {
          return this.tax;
        }
        return (await this.fyo.getValue(
          ModelNameEnum.Item,
          this.item,
          'tax'
        )) as string | undefined;
      },
    },
    amount: {
      formula: () => {
        const amount = (this.rate ?? this.fyo.pesa(0)).mul(this.quantity ?? 0);
        return this.order?.roundToMinorUnit(amount) ?? amount;
      },
    },
  };

  validations: ValidationMap = {
    transferQuantity: (value: DocValue) => {
      if (Number(value) <= 0) {
        throw new ValidationError(
          this.fyo.t`An order line's quantity must be above zero.`
        );
      }
    },
    unitConversionFactor: (value: DocValue) => {
      if (Number(value) <= 0) {
        throw new ValidationError(
          this.fyo.t`Unit ${this.transferUnit!} has no conversion to ${this
            .unit!} for item ${this.item!}.`
        );
      }
    },
  };
}
