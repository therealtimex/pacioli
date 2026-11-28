import { NotImplemented } from 'fyo/utils/errors';
import { SchemaMap } from 'schemas/types';
import { DatabaseDemuxBase, DatabaseMethod } from 'utils/db/types';

/**
 * Default database demux. The desktop app reached the database in its main
 * process over IPC; the headless core passes a DatabaseDemux of its own
 * (`backend/database/manager`, see server/core.ts and tests/helpers.ts), so
 * every method here throws.
 */
export class DatabaseDemux extends DatabaseDemuxBase {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(isElectron?: boolean) {
    super();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async getSchemaMap(): Promise<SchemaMap> {
    throw new NotImplemented();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async createNewDatabase(): Promise<string> {
    throw new NotImplemented();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async connectToDatabase(): Promise<string> {
    throw new NotImplemented();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async call(method: DatabaseMethod): Promise<unknown> {
    throw new NotImplemented(method);
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async callBespoke(method: string): Promise<unknown> {
    throw new NotImplemented(method);
  }
}
