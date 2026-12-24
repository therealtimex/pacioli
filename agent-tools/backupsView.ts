/**
 * Issue 362: `GET /api/view/backups`, how many backups this company file has
 * and how much room they take, for Settings (backend/database/backupRoom.ts).
 * `room` is null when the folder couldn't be read, or for a company in
 * memory: the page says it couldn't check, never "0".
 */
import { backupRoom } from 'backend/database/backupRoom';
import type { BackupsView } from './viewTypes';

export function backupsView(dbPath: string | undefined): BackupsView {
  const checkedAt = new Date().toISOString();
  try {
    return { checkedAt, room: backupRoom(dbPath) };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(
      `[pacioli] could not check the backups: ${(error as Error).message}`
    );
    return { checkedAt, room: null };
  }
}
