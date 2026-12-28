import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import { DatabaseError } from 'fyo/utils/errors';
import path from 'path';
import { DatabaseDemuxBase, DatabaseMethod } from 'utils/db/types';
import { getMapFromList } from 'utils/index';
import { Version } from 'utils/version';
import { getSchemas } from '../../schemas';
import { databaseMethodSet, unlinkIfExists } from '../helpers';
import {
  backupBaseName,
  backupStamp,
  placeBackup,
  tempBackupPath,
} from './backup';
import { pruneBackups } from './backupRetention';
import { isBackedUpFor, noteBackupFor } from './indexBackup';
import { keepSourcesWithBackups } from './backupSources';
import { copyPrefix } from './copyPrefix';
import { DB_FILE_MODE, DB_FOLDER_MODE } from './fileMode';
import { takeBackCutTables } from './cutUpdate';
import { refuseNewerFile } from './neededVersion';
import patches from '../patches';
import { BespokeQueries } from './bespoke';
import DatabaseCore, { recordInTests } from './core';
import { runPatches } from './runPatch';
import { BespokeFunction, Patch, RawCustomField } from './types';

export class DatabaseManager extends DatabaseDemuxBase {
  db?: DatabaseCore;
  rawCustomFields: RawCustomField[] = [];
  /** Pacioli (Spike 04 r2): the country code the open file was connected with. */
  countryCode?: string;
  /**
   * Pacioli (Spike 03 / WP1.2): the backup taken by this open before the
   * patches ran, if any. Patches that rewrite data refuse to run without it.
   */
  backupPath?: string;
  /** When this open started (ISO). Lets a patch tell what migrate just wrote. */
  openedAt?: string;
  /** Tests skip backups (upstream); a test that needs one sets this. */
  backupInTests = false;

  get #isInitialized(): boolean {
    return this.db !== undefined && this.db.knex !== undefined;
  }

  getSchemaMap() {
    if (this.#isInitialized) {
      return this.db?.schemaMap ?? getSchemas('-', this.rawCustomFields);
    }

    return getSchemas('-', this.rawCustomFields);
  }

  async createNewDatabase(dbPath: string, countryCode: string) {
    await unlinkIfExists(dbPath);
    return await this.connectToDatabase(dbPath, countryCode);
  }

  async connectToDatabase(dbPath: string, countryCode?: string) {
    countryCode = await this._connect(dbPath, countryCode);
    await this.#migrate();
    recordInTests(this.db!, 'opened');
    return countryCode;
  }

  async _connect(dbPath: string, countryCode?: string) {
    // Issue 359: before anything is written, a backup or a patch included.
    refuseNewerFile(dbPath);
    // The server has done it already, and tells the owner (server/core.ts).
    takeBackCutTables(dbPath);
    this.backupPath = undefined;
    this.openedAt = new Date().toISOString();
    // Pacioli (Spike 04 r2, lead item 7): a reconnect during the first
    // session (updateSchemas' replaceDatabaseCore) keeps the country the file
    // was opened with; SystemSettings has no countryCode yet, and reading it
    // would give 'in'.
    const kept =
      this.countryCode && this.db?.dbPath === dbPath
        ? this.countryCode
        : undefined;
    const code: string =
      countryCode ?? kept ?? (await DatabaseCore.getCountryCode(dbPath));
    countryCode = code;
    this.countryCode = code;
    this.db = new DatabaseCore(dbPath);
    await this.db.connect();
    await this.setRawCustomFields();
    const schemaMap = getSchemas(countryCode, this.rawCustomFields);
    this.db.setSchemaMap(schemaMap);
    return countryCode;
  }

  async setRawCustomFields() {
    try {
      this.rawCustomFields = (await this.db?.knex?.(
        'CustomField'
      )) as RawCustomField[];
    } catch {}
  }

  async #migrate(): Promise<void> {
    if (!this.#isInitialized) {
      return;
    }

    const isFirstRun = await this.#getIsFirstRun();
    if (isFirstRun) {
      await this.db!.migrate();
    }

    await this.#executeMigration();
  }

  async #executeMigration() {
    const version = await this.#getAppVersion();
    const patches = await this.#getPatchesToExecute(version);

    const hasPatches = !!patches.pre.length || !!patches.post.length;
    if (hasPatches) {
      await this.#createBackup();
      this.db!.ledgerRecord?.updateBegins('patches');
    }

    await runPatches(patches.pre, this, version);
    await this.db!.migrate({
      pre: async (onlyIndexes) => {
        if (hasPatches) {
          return;
        }
        // No row and no table changes, so the record has nothing to say of it.
        if (onlyIndexes) return await this.#backupForIndexes(onlyIndexes);

        await this.#createBackup();
        this.db!.ledgerRecord?.updateBegins('tables');
      },
      post: () => {
        if (!hasPatches) this.db!.ledgerRecord?.updateEnds('tables');
        return Promise.resolve();
      },
    });
    await runPatches(patches.post, this, version);
    // Each patch was looked at already, and the tables are made without a
    // transaction: what this finds is nobody's to report as done.
    if (await this.db!.transaction!.undoLeftOpen())
      throw new DatabaseError(
        'Pacioli did not open the company file: its update did not end as it should. Start Pacioli again.'
      );
    if (hasPatches) this.db!.ledgerRecord?.updateEnds('patches');
  }

  async #getPatchesToExecute(
    version: string
  ): Promise<{ pre: Patch[]; post: Patch[] }> {
    if (this.db === undefined) {
      return { pre: [], post: [] };
    }

    const query = (await this.db.knex!('PatchRun').select()) as {
      name: string;
      version?: string;
      failed?: boolean;
    }[];

    const runPatchesMap = getMapFromList(query, 'name');
    /**
     * A patch is run only if:
     * - it hasn't run and was added in a future version
     *    i.e. app version is before patch added version
     * - it ran but failed in some other version (i.e fixed)
     */
    const filtered = patches
      .filter((p) => {
        const exec = runPatchesMap[p.name];
        if (!exec && Version.lte(version, p.version)) {
          return true;
        }

        if (exec?.failed && (exec.version !== version || p.patch.retryFailed)) {
          return true;
        }

        return false;
      })
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

    return {
      pre: filtered.filter((p) => p.patch.beforeMigrate),
      post: filtered.filter((p) => !p.patch.beforeMigrate),
    };
  }

  async call(method: DatabaseMethod, ...args: unknown[]) {
    if (!this.#isInitialized) {
      return;
    }

    if (!databaseMethodSet.has(method)) {
      return;
    }

    // @ts-ignore
    const response = await this.db[method](...args);
    if (method === 'close') {
      delete this.db;
    }

    return response;
  }

  async callBespoke(method: string, ...args: unknown[]): Promise<unknown> {
    if (!this.#isInitialized) {
      return;
    }

    if (!BespokeQueries.hasOwnProperty(method)) {
      throw new DatabaseError(`invalid bespoke db function ${method}`);
    }

    const queryFunction: BespokeFunction =
      BespokeQueries[method as keyof BespokeFunction];
    return await queryFunction(this.db!, ...args);
  }

  async #getIsFirstRun(): Promise<boolean> {
    const knex = this.db?.knex;
    if (!knex) {
      return true;
    }

    const query = await knex('sqlite_master').where({
      type: 'table',
      name: 'PatchRun',
    });
    return !query.length;
  }

  /** One for one version and the same indexes, not one more at each start. */
  async #backupForIndexes(indexes: string[]) {
    const { dbPath } = this.db!;
    if (isBackedUpFor(dbPath, indexes)) return;
    await this.#createBackup();
    if (!this.backupPath) return;
    try {
      noteBackupFor(dbPath, indexes, this.backupPath);
    } catch (error) {
      fs.rmSync(this.backupPath, { force: true });
      this.backupPath = undefined;
      throw error;
    }
  }

  async #createBackup() {
    const { dbPath } = this.db ?? {};
    if (!dbPath || (process.env.IS_TEST && !this.backupInTests)) {
      return;
    }

    const target = await this.#getBackupTarget();
    if (!target) {
      return;
    }

    const db = this.getDriver();
    if (!db) {
      return;
    }

    const tempPath = tempBackupPath(target.folder, target.base);
    try {
      await db.backup(tempPath);
      // A copy of the books: owner only, like the company file (fileMode.ts).
      // Set before placing, so the placed link or copy has it too.
      fs.chmodSync(tempPath, DB_FILE_MODE);
      this.backupPath = placeBackup(tempPath, target.prefix);
    } catch (error) {
      // On a full disk each start would leave a part of one more.
      fs.rmSync(tempPath, { force: true });
      throw error;
    } finally {
      db.close();
    }
    // Issue 231 part 2: the attached source files, kept with the backups.
    // Never stops the open (local-app/backupSources.js).
    keepSourcesWithBackups(
      path.join(path.dirname(dbPath), 'sources'),
      target.folder
    );
    // The retention rule runs only now, after this backup is in place.
    pruneBackups(target.folder, this.backupPath);
  }

  /**
   * Pacioli (Spike 04 / WP1.5): each backup has its own name, from the
   * open's timestamp and the content's SHA-256 (`backend/database/backup.ts`).
   * Upstream's `<file>_<version>_<day>` let a second open the same day
   * overwrite the first backup.
   */
  async #getBackupTarget() {
    const { dbPath } = this.db ?? {};
    if (dbPath === ':memory:' || !dbPath) {
      return null;
    }

    const base = `${this.#copyPrefix()}${backupBaseName(dbPath)}`;
    const folder = path.join(path.dirname(dbPath), 'backups');
    const version = await this.#getAppVersion();
    const stamp = backupStamp(this.openedAt ?? new Date().toISOString());
    // Created owner only; an existing folder keeps its mode.
    fs.ensureDirSync(folder, DB_FOLDER_MODE);
    return {
      folder,
      base,
      prefix: path.join(folder, `${base}_${version}_${stamp}`),
    };
  }

  /** Issue 376: a copy's backups are named as such. */
  #copyPrefix(): string {
    const db = this.getDriver();
    try {
      return db ? copyPrefix(db) : '';
    } finally {
      db?.close();
    }
  }

  async #getAppVersion(): Promise<string> {
    const knex = this.db?.knex;
    if (!knex) {
      return '0.0.0';
    }

    const query = await knex('SingleValue')
      .select('value')
      .where({ fieldname: 'version', parent: 'SystemSettings' });
    const value = (query[0] as undefined | { value: string })?.value;
    return value || '0.0.0';
  }

  getDriver() {
    const { dbPath } = this.db ?? {};
    if (!dbPath) {
      return null;
    }

    return BetterSQLite3(dbPath, { readonly: true });
  }
}

export default new DatabaseManager();
