/**
 * Issue 335: on the cancel of a supplier's bill with a discount before tax,
 * the owner reads directly above the decision that the discount can't be
 * entered again yet. The sentence is all there is, so it has no jump.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import en from '../src/locales/en';
import pl from '../src/locales/pl';
import vi from '../src/locales/vi';
import { allNodes, mountPage, textOf } from './sfc';

const src = path.resolve(__dirname, '../src');
const ABOVE = path.join(src, 'components/NoticeAbove.vue');
const jumps = async (props: Record<string, unknown>) => {
  const p = await mountPage(ABOVE, { props });
  const n = allNodes(p.root).filter(
    (x) => x.props['data-test'] === 'notice-above-jump'
  ).length;
  const text = textOf(p.root);
  p.unmount();
  return { n, text };
};

test('issue 335: the sentence, and a jump only to a notice', async (t) => {
  const own = await jumps({ title: 'A title', text: 'A sentence.' });
  t.equal(own.n, 0, 'no notice to go to');
  t.ok(own.text.includes('A sentence.') && own.text.includes('A title'));
  t.equal((await jumps({ title: 'T', text: 'S', target: 'x' })).n, 1);
});

test('issue 335: directly above the decision, for who decides', (t) => {
  const page = fs.readFileSync(
    path.join(src, 'pages/ApprovalDetail.vue'),
    'utf8'
  );
  const at = page.indexOf("t('discountGoes.above')");
  t.ok(at > 0 && at < page.indexOf('<DecidePanel'));
  t.ok(page.includes("approval.discountGoes.why === 'more'"), 'by its kind');
  const box = page.slice(page.lastIndexOf('<NoticeAbove', at), at);
  t.ok(
    box.includes('!approval.decision && !reader && approval.discountGoes'),
    box
  );
  t.end();
});

test('issue 335: finance-architect’s words in the three languages', (t) => {
  const of = (l: unknown) =>
    JSON.stringify(l).match(/"discountGoes\.above":"([^"]*)"/)?.[1];
  const more = (l: unknown) =>
    JSON.stringify(l).match(/"discountGoes\.more":"([^"]*)"/)?.[1];
  t.deepEqual([en, vi, pl].map(more), [
    'This bill covers more goods than its receipt. If you cancel it, you cannot enter the same discount again against that receipt. Ask your accountant first.',
    'Hóa đơn này có số lượng hàng lớn hơn phiếu nhập kho. Nếu hủy hóa đơn, bạn không thể nhập lại cùng khoản chiết khấu theo phiếu nhập kho đó. Hãy hỏi kế toán trước.',
    'Faktura obejmuje więcej towaru niż przyjęcie. Po jej anulowaniu nie można ponownie wprowadzić tego samego rabatu na podstawie tego przyjęcia. Najpierw zapytaj księgowego.',
  ]);
  t.deepEqual([en, vi, pl].map(of), [
    "This bill has a discount before tax. Pacioli can't enter that discount again yet. Ask your accountant before you approve.",
    'Hóa đơn này có chiết khấu trước thuế. Hiện Pacioli chưa nhập lại được khoản chiết khấu đó. Hãy hỏi kế toán trước khi duyệt.',
    'Ta faktura ma rabat przed podatkiem. Pacioli nie pozwala jeszcze wprowadzić go ponownie. Zanim zatwierdzisz, zapytaj księgowego.',
  ]);
  t.end();
});
