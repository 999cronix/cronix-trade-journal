import { RequestError } from "@/server/validation";
import Database from "better-sqlite3";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { dataDir, db } from "@/db";

/**
 * Local backups of the journal. `VACUUM INTO` writes a consistent single-file copy of a live WAL
 * database (copying journal.db alone would lose what still sits in the -wal file). Copies live in
 * `<data dir>/backups/`, owner-only, next to a copy of `.secret` (without it the encrypted broker
 * credentials in a restore are unreadable). Never point the data directory into a synced folder.
 */
export const KEEP_BACKUPS = 10;
/** Safety copies from before a schema upgrade are rarer and matter more; keep a few apart. */
export const KEEP_PRE_MIGRATION = 3;

export type BackupInfo = { name: string; reason: string; createdAt: string; size: number };
export type BackupResult = BackupInfo & {
  integrity: string;
  foreignKeyViolations: number;
  schemaVersion: number;
};

const NAME = /^journal-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)-([a-z][a-z-]{0,30})\.db$/;
const SYNCED = ["/Library/Mobile Documents/", "/Library/CloudStorage/"];

const backupsOf = (directory: string) => join(directory, "backups");

function assertNotSynced(directory: string): void {
  const real = realpathSync(directory);
  if (SYNCED.some((marker) => real.includes(marker)))
    throw new Error(
      "The journal data directory is inside a synced folder (iCloud and similar). Set JOURNAL_DATA_DIR to a local folder; backups must not be uploaded.",
    );
}

/** Opens a finished backup read-only and checks it the way a restore would. */
export function verifyBackup(file: string): {
  ok: boolean;
  integrity: string;
  foreignKeyViolations: number;
  schemaVersion: number;
} {
  let copy: Database.Database | undefined;
  try {
    copy = new Database(file, { readonly: true, fileMustExist: true });
    const integrity = (copy.pragma("integrity_check") as { integrity_check: string }[])
      .map((row) => row.integrity_check)
      .join("; ");
    const foreignKeyViolations = (copy.pragma("foreign_key_check") as unknown[]).length;
    const schemaVersion = copy.pragma("user_version", { simple: true }) as number;
    return {
      ok: integrity === "ok" && foreignKeyViolations === 0,
      integrity,
      foreignKeyViolations,
      schemaVersion,
    };
  } catch {
    return { ok: false, integrity: "unreadable", foreignKeyViolations: 0, schemaVersion: 0 };
  } finally {
    copy?.close();
  }
}

export function listBackupFiles(directory: string): BackupInfo[] {
  const folder = backupsOf(directory);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .flatMap((name) => {
      const match = NAME.exec(name);
      if (!match) return [];
      const stat = statSync(join(folder, name));
      return [{ name, reason: match[2]!, createdAt: stat.mtime.toISOString(), size: stat.size }];
    })
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

function rotate(directory: string): void {
  const all = listBackupFiles(directory);
  const keep = new Set([
    ...all.filter((b) => b.reason === "pre-migration").slice(0, KEEP_PRE_MIGRATION),
    ...all.filter((b) => b.reason !== "pre-migration").slice(0, KEEP_BACKUPS),
  ]);
  for (const backup of all)
    if (!keep.has(backup)) unlinkSync(join(backupsOf(directory), backup.name));
}

/** Core of every backup; takes the connection explicitly so the migration can use it before `db` exists. */
export function backupDatabase(
  sqlite: Database.Database,
  directory: string,
  reason: string,
): BackupResult {
  if (!/^[a-z][a-z-]{0,30}$/.test(reason))
    throw new Error("Invalid backup reason: use lowercase letters and dashes.");
  assertNotSynced(directory);
  const folder = backupsOf(directory);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `journal-${stamp}-${reason}.db`;
  const target = join(folder, name);
  try {
    sqlite.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  } catch (error) {
    rmSync(target, { force: true }); // never leave a half-written copy that looks like a backup
    throw error;
  }
  chmodSync(target, 0o600);
  const key = join(directory, ".secret");
  if (existsSync(key)) {
    copyFileSync(key, join(folder, ".secret"));
    chmodSync(join(folder, ".secret"), 0o600);
  }
  const { ok: _ok, ...checks } = verifyBackup(target);
  rotate(directory);
  return {
    name,
    reason,
    createdAt: new Date().toISOString(),
    size: statSync(target).size,
    ...checks,
  };
}

export const createBackup = (reason = "manual"): BackupResult =>
  backupDatabase(db.$client, dataDir(), reason);

export const listBackups = (): BackupInfo[] => listBackupFiles(dataDir());

/** Backup before an irreversible step: refuses to continue unless the copy verifies clean. */
export const createVerifiedBackup = (reason: string): BackupResult => {
  const result = createBackup(reason);
  if (result.integrity !== "ok" || result.foreignKeyViolations > 0)
    throw new RequestError("The safety backup failed its check, so nothing was deleted.", 409);
  return result;
};
