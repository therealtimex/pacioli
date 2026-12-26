/**
 * Issue 303: while a large batch is approved or posted, what else is asked of
 * that company waits until it ends, a revoke too. The page says so once an
 * answer has taken two seconds, so nobody takes a click for done.
 */
import { reactive } from 'vue';

export const slowAnswer = reactive({ busy: false });
const LOOK_MS = 2000;
let waiting = 0;

/** `ask`, and while it waits: is Pacioli busy (`/api/health`)? */
export async function askPatiently(
  ask: () => Promise<Response>,
  isBusy: () => Promise<boolean>
): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let answered = false;
  let counted = false;
  const lookLater = () => {
    timer = setTimeout(() => void look(), LOOK_MS);
  };
  const look = async () => {
    const busy = await isBusy().catch(() => false);
    if (answered) return;
    if (!busy) return lookLater();
    counted = true;
    waiting++;
    slowAnswer.busy = true;
  };
  lookLater();
  try {
    return await ask();
  } finally {
    answered = true;
    if (timer !== undefined) clearTimeout(timer);
    if (counted) slowAnswer.busy = --waiting > 0;
  }
}
