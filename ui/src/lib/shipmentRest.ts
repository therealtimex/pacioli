/** What is left to invoice of a shipment that is invoiced in part, in words. */
import type { PartlyInvoiced } from '../../../agent-tools/viewTypes';
import { num } from './format';
import { t } from './session';

export const restWords = (p: PartlyInvoiced) =>
  p.goods
    .map((g) =>
      t('close.goodsRest', {
        item: g.item,
        rest: num(g.rest),
        shipped: num(g.shipped),
      })
    )
    .join(', ');
