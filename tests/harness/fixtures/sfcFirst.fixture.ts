/**
 * core r103: compiles a page and leaves it in sfc.ts's cache. The next
 * fixture (sfcSecond) sees an empty cache when the harness is on.
 */
import path from 'path';
import test from 'tape';
import { loadSfc } from '../../../ui/tests/sfc';

test('sfcFirst: a page compiled and cached', (t) => {
  loadSfc(path.resolve(__dirname, '../../../ui/src/components/ui/Label.vue'));
  t.pass('compiled');
  t.end();
});
