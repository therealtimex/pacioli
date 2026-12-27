import { h } from 'vue';
import CustomsGoodsTable from '../../src/components/CustomsGoodsTable.vue';
import type { ImportRow } from '../../src/lib/customsImports';
import { as, SIGNED_IN } from '../as';
import { IMPORT_DONE, IMPORT_PART } from '../sample/customsImports';
import { defineEntry } from '../types';

const table = (d: ImportRow, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(CustomsGoodsTable, { goods: d.goods })
  );

export default defineEntry({
  id: 'customs-goods-table',
  title: 'Imports: the goods of a customs declaration',
  group: 'Statements',
  source: 'CustomsGoodsTable.vue',
  about:
    'Vietnam (issue 403): each kind of goods with its customs value, taxes and the supplier’s bill, on the approval and on the declaration’s own page. A dash is an amount that isn’t on the paper, which isn’t 0.',
  notApplicable: {
    disabled: 'It only shows and links; nothing on it can be off.',
    loading: 'The page shows its own loading state.',
    error: 'The page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One kind of goods, with its bill',
      render: table(IMPORT_DONE),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'Two, one without a bill yet',
      render: table(IMPORT_PART),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the bill',
      focus: 'a',
      render: table(IMPORT_DONE),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: table(IMPORT_PART, 'vi'),
    },
  ],
});
