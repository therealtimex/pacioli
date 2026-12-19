import { pack } from '../locales';

/**
 * Settings' approver actions log: an action's words. Sweep 12-19 (set3
 * FU 2): every action the server logs has words in the three languages
 * (ui/tests/testApproverLogWords1219 reads the writers' action names from
 * the source); an action without them, from a newer server, shows its code.
 * The rows with their own words (a change, the key, the time zone, …) are
 * Settings.vue's.
 */
export function approverActionWords(
  action: string,
  detail: Record<string, unknown> | null | undefined,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const key = `settings.log.action.${action}`;
  if (!(key in pack('en').messages)) return action;
  const d = detail ?? {};
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return t(key, {
    name:
      str(d.fullName) ||
      str(d.name) ||
      str(d.cashier) ||
      str(d.party) ||
      str(d.budget),
    id: str(d.id) || str(d.company) || str(d.cashier),
  });
}
