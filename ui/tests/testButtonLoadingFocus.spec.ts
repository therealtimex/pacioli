import path from 'path';
import test from 'tape';
import { allNodes, mountSfc } from './sfc';

const button = path.resolve(__dirname, '../src/components/ui/Button.vue');

test('loading button stays focusable and blocks activation', (t) => {
  const m = mountSfc(button, { loading: true, type: 'submit' });
  const node = allNodes(m.root).find((n) => n.tag === 'button');
  t.ok(node, 'a native button is rendered');
  t.equal(
    node?.props.disabled,
    false,
    'loading does not disable the focused button'
  );
  t.equal(
    node?.props['aria-disabled'],
    true,
    'assistive technology hears that it cannot be used'
  );
  t.equal(node?.props['aria-busy'], true, 'busy state is announced');
  let prevented = false;
  let stopped = false;
  (node?.props.onClick as (e: object) => void)({
    preventDefault: () => {
      prevented = true;
    },
    stopImmediatePropagation: () => {
      stopped = true;
    },
  });
  t.ok(
    prevented && stopped,
    'a click cannot submit or reach a parent action while loading'
  );
  m.unmount();
  t.end();
});

test('ordinary and explicitly disabled buttons keep their controls', (t) => {
  const normal = mountSfc(button, { loading: false });
  const normalNode = allNodes(normal.root).find((n) => n.tag === 'button');
  t.equal(normalNode?.props.disabled, false, 'an ordinary button is enabled');
  t.equal(
    normalNode?.props['aria-disabled'],
    undefined,
    'no false disabled announcement'
  );
  normal.unmount();
  const disabled = mountSfc(button, { disabled: true });
  const disabledNode = allNodes(disabled.root).find((n) => n.tag === 'button');
  t.equal(
    disabledNode?.props.disabled,
    true,
    'an explicit disable remains native'
  );
  disabled.unmount();
  t.end();
});
