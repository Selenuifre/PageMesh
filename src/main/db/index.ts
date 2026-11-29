import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS, SCHEMA_VERSION } from './schema'

export type Db = DatabaseSync

export interface OpenDbOptions {
  file: string
  readonly?: boolean
}

export function openDatabase({ file, readonly = false }: OpenDbOptions): Db {
  const db = new DatabaseSync(file, { readOnly: readonly })
  if (!readonly) {
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA synchronous = NORMAL;')
    db.exec('PRAGMA foreign_keys = ON;')
    db.exec('PRAGMA busy_timeout = 5000;')
  }
  return db
}

export function migrate(db: Db): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
  let version = Number(row?.user_version ?? 0)
  if (!Number.isFinite(version) || version < 0) version = 0
  if (version > SCHEMA_VERSION) {
    throw new Error(`数据库版本 ${version} 高于程序支持的 ${SCHEMA_VERSION}`)
  }
  while (version < SCHEMA_VERSION) {
    const next = version + 1
    const sql = MIGRATIONS[next]
    if (!sql) throw new Error(`缺少迁移脚本 v${next}`)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(sql)
      db.exec(`PRAGMA user_version = ${next}`)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // ignore rollback failure
      }
      throw error
    }
    version = next
  }
  return version
}

export function tableExists(db: Db, name: string): boolean {
  const row = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  return Boolean(row)
}
