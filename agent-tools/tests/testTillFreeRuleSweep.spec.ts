import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { refuseTillFreeItems } from '../till/tillWrites';
import { AgentToolError } from '../errors';

test('a till sale rejects a free item added by a pricing rule after save', (t) => {
  t.doesNotThrow(() =>
    refuseTillFreeItems({
      items: [{ item: 'Tea', isFreeItem: false }],
    } as unknown as Doc)
  );
  try {
    refuseTillFreeItems({
      items: [{ item: 'Bonus Tea', isFreeItem: true }],
    } as unknown as Doc);
    t.fail('a free item must be refused');
  } catch (error) {
    t.ok(error instanceof AgentToolError);
    const e = error as AgentToolError;
    t.equal(e.code, 'BUSINESS_RULE_VIOLATION');
    t.equal(e.details?.reason, 'PRICING_RULE_FREE_ITEMS');
    t.equal(e.details?.item, 'Bonus Tea');
    t.ok(
      e.message.includes('Disable the rule, then price the sale again'),
      'reason and way out'
    );
  }
  t.end();
});
