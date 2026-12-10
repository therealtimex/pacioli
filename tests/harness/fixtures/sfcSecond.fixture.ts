/** core r103: no page compiled by an earlier file is still cached. */
import test from 'tape';
import { forgetCompiled } from '../../../ui/tests/sfc';

test('sfcSecond: nothing compiled by the file before', (t) => {
  t.equal(forgetCompiled(), 0, 'nothing compiled by the file before');
  t.end();
});
