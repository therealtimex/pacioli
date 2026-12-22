/**
 * Issue 261: the items a till would refuse for their tax (it is for
 * purchases), named before a customer stands there: in get_company_context,
 * and on the page of tax templates. Only where a till has been used.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { companyTodaySync } from 'models/companyTimeZone';
import { wrongSidesOf } from 'models/baseModels/Tax/wrongSide';
import { ModelNameEnum } from 'models/types';

export interface TillTaxItem {
  item: string;
  tax: string;
  /** What to set the item's tax to; null: `fits` has the choice. */
  takes: string | null;
  fits: string[];
}

/** By name; empty when the till would refuse none. */
export async function tillTaxItems(fyo: Fyo): Promise<TillTaxItem[]> {
  const [used] = await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name'],
    limit: 1,
  });
  if (!used) return [];
  const groups = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.ItemGroup, {
        fields: ['name', 'tax'],
      })) as { name: string; tax?: string | null }[]
    ).map((g) => [g.name, g.tax])
  );
  const items = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['name', 'tax', 'itemGroup', 'for'],
      orderBy: 'name',
      order: 'asc',
    })) as {
      name: string;
      tax?: string | null;
      itemGroup?: string | null;
      for?: string;
    }[]
  )
    .filter((i) => i.for !== 'Purchases')
    .map((i) => ({
      item: i.name,
      tax: i.tax || groups.get(i.itemGroup ?? '') || '',
    }));
  // The till's own check, on a sale of each of them.
  const sale = {
    fyo,
    schemaName: ModelNameEnum.SalesInvoice,
    date: companyTodaySync(fyo),
    items,
  };
  return (await wrongSidesOf(sale as unknown as Doc)).map(
    ({ item, tax, takes, fits }) => ({ item, tax, takes, fits })
  );
}
