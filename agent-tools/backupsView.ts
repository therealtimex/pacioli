/**
 * Issue 362: `GET /api/view/backups`, how many backups this company file has
 * and how much room they take, for Settings (backend/database/backupRoom.ts).
 * `room` is null when the folder couldn't be read, or for a company in
 * memory: the page says it couldn't check, never "0". `folder` is where they
 * are (issue 373), said also when it couldn't be read.
 */
import { backupRoom, folderOf } from 'backend/database/backupRoom';
import type { BackupsView } from './viewTypes';

export function backupsView(dbPath: string | undefined): BackupsView {
  const checkedAt = new Date().toISOString();
  const folder = folderOf(dbPath);
  try {
    return { checkedAt, folder, room: backupRoom(dbPath) };
  } catch (error) {
    // eslint-disable-next-line no-console
    console.log(
      `[pacioli] could not check the backups: ${(error as Error).message}`
    );
    return { checkedAt, folder, room: null };
  }
}
