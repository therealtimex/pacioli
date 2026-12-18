/**
 * Issue 231 part 2: Pacioli's backups keep the attached source files.
 *
 * A company's source files (#36) are kept in `sources/` next to its company
 * file, each named by its SHA-256 (agent-tools/sources/store.ts). A backup
 * of the company file is of the database only, so a company restored from
 * its backups alone had every attached file named and none there.
 *
 * After each backup is in place (the core's at every open, the launcher's
 * before a new build opens the file, for main and each company folder),
 * `keepSources` copies the files of `sources/` that aren't kept yet into
 * `sources/` inside that backups folder:
 *
 *   <folder>/sources/<sha256>                    the files attached
 *   <folder>/backups/<company file backups>
 *   <folder>/backups/sources/<sha256>            kept with the backups
 *
 * - A file's name is its hash and it never changes, so each backup copies
 *   only the files not kept yet. A kept copy is checked against its name
 *   at every backup: one damaged (even at its own size) is copied again
 *   from `sources/` (verifier S4-1 on 231b, lead: by hash, not size).
 * - Only a file whose content matches its name is copied; one changed on
 *   disk is left out and named in the log. So is anything not named by a
 *   hash (a `.tmp` from an attach in progress).
 * - Copied, not linked: a hard link shares the bytes, so a file damaged in
 *   `sources/` would be damaged in the backup too. Through a temporary file,
 *   checked again, owner only; the folder 0700, as `sources/` is.
 * - With nothing attached, no folder is made.
 * - Retention (backend/database/backupRetention.ts) removes only company
 *   file backups by their names, never this folder: a kept backup can't
 *   name a file that's gone.
 * - It never throws: a file that can't be kept is in `failed`, logged, and
 *   named by get_period_close_check (`sourceFilesNotKept`). A backup or an
 *   open never stops for it (lead, LEAD-OK-231b L-1).
 *
 * Plain JS: the launcher runs it before any TypeScript is loaded; the core
 * requires it (backend/database/manager.ts).
 */
/* eslint-disable */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HEX64 = /^[0-9a-f]{64}$/;

function sha256File(file) {
  return crypto
    .createHash('sha256')
    .update(fs.readFileSync(file))
    .digest('hex');
}

/**
 * Copies into `<backups>/sources/` each file of `sourcesFolder` not kept
 * there yet. Returns { kept, already, skipped, failed }: hashes copied now,
 * the count kept before and still matching, files left out (not matching
 * their name), and
 * { sha256, error } for each that couldn't be copied.
 */
function keepSources(sourcesFolder, backupsFolder, options = {}) {
  const log = options.log || ((m) => console.log(m));
  const out = { kept: [], already: 0, skipped: [], failed: [] };
  let names;
  try {
    if (!fs.existsSync(sourcesFolder)) return out;
    names = fs
      .readdirSync(sourcesFolder)
      .filter((n) => HEX64.test(n))
      .sort();
  } catch (err) {
    out.failed.push({ sha256: null, error: err.message });
    log(`[pacioli] source files not kept with the backups: ${err.message}`);
    return out;
  }
  if (!names.length) return out;

  const to = path.join(backupsFolder, 'sources');
  try {
    fs.mkdirSync(to, { recursive: true, mode: 0o700 });
    fs.chmodSync(to, 0o700);
  } catch (err) {
    for (const sha256 of names) out.failed.push({ sha256, error: err.message });
    log(
      `[pacioli] ${names.length} source file(s) not kept with the backups: ${err.message}`
    );
    return out;
  }

  for (const sha256 of names) {
    const from = path.join(sourcesFolder, sha256);
    const dest = path.join(to, sha256);
    let tmp = null;
    try {
      const st = fs.statSync(from);
      if (!st.isFile()) continue;
      if (fs.existsSync(dest) && sha256File(dest) === sha256) {
        out.already += 1;
        continue;
      }
      if (sha256File(from) !== sha256) {
        out.skipped.push(sha256);
        log(
          `[pacioli] source file ${sha256} no longer matches its name; not kept with the backups`
        );
        continue;
      }
      tmp = `${dest}.${process.pid}.${crypto
        .randomBytes(4)
        .toString('hex')}.tmp`;
      fs.copyFileSync(from, tmp, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(tmp, 0o600);
      if (sha256File(tmp) !== sha256)
        throw new Error('the copy does not match');
      // A damaged kept copy is replaced by this one, checked above.
      fs.renameSync(tmp, dest);
      tmp = null;
      out.kept.push(sha256);
    } catch (err) {
      out.failed.push({ sha256, error: err.message });
      log(
        `[pacioli] source file ${sha256} not kept with the backups: ${err.message}`
      );
    } finally {
      if (tmp) {
        try {
          fs.unlinkSync(tmp);
        } catch {}
      }
    }
  }
  if (out.kept.length)
    log(
      `[pacioli] kept ${out.kept.length} source file(s) with the backups in ${to}`
    );
  return out;
}

module.exports = { keepSources, HEX64 };
