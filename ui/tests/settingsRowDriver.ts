/**
 * Task set1 (issue 129): driving a SettingsRow (G3 S7) on a mounted page,
 * by its idBase: open it (Change), type its reason, and save it (its
 * form's submit), as an owner does. The row's own ids: `${base}-change`,
 * `${base}-reason`, `${base}-edit` (ui/src/components/ui/SettingsRow.vue).
 */
import { noop, settle } from './sfc';
import type { TestNode } from './sfc';

interface PageLike {
  where(key: string, value: unknown): TestNode[];
}

const byId = (p: PageLike, id: string): TestNode | null =>
  p.where('id', id)[0] ?? null;

/** Whether the row is open (its editor shows). */
export const rowOpen = (p: PageLike, base: string): boolean =>
  !!byId(p, `${base}-edit`);

/** Whether the row offers Change (the owner's, and closed). */
export const rowHasChange = (p: PageLike, base: string): boolean =>
  !!byId(p, `${base}-change`);

/** Press Change (once open, nothing more to do). */
export async function openRow(p: PageLike, base: string): Promise<void> {
  if (rowOpen(p, base)) return;
  const n = byId(p, `${base}-change`);
  const click = n?.props.onClick;
  if (typeof click !== 'function') throw new Error(`no Change on ${base}`);
  await (click as (e: unknown) => unknown)({});
  await settle();
}

/** The row's reason field. */
export const rowReasonField = (p: PageLike, base: string): TestNode | null =>
  byId(p, `${base}-reason`);

/** Type the row's reason. */
export function fillRowReason(p: PageLike, base: string, text: string): void {
  const el = byId(p, `${base}-reason`);
  const input = el?.props.onInput;
  if (typeof input !== 'function') throw new Error(`no reason on ${base}`);
  (input as (e: unknown) => void)({ target: { value: text } });
}

/** Press Save (the row's form submits). */
export async function saveRow(p: PageLike, base: string): Promise<void> {
  const form = byId(p, `${base}-edit`);
  const submit = form?.props.onSubmit;
  if (typeof submit !== 'function') throw new Error(`no form on ${base}`);
  await (submit as (e: unknown) => unknown)({ preventDefault: noop });
  await settle();
}

/** Open, type the reason and save: the row's whole change. */
export async function changeRow(
  p: PageLike,
  base: string,
  reason: string,
  edit?: () => unknown
): Promise<void> {
  await openRow(p, base);
  if (edit) await edit();
  fillRowReason(p, base, reason);
  await saveRow(p, base);
}
