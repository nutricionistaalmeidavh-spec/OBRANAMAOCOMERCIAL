import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { applyLanMigrations } from './migrations.mjs'
import { LanRepositoryCore, SCHEMA } from './repository-core.mjs'

export class LanRepository extends LanRepositoryCore {
  constructor({ filename }) {
    if (!filename) throw new Error('Arquivo do banco LAN não informado.')
    if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true })
    const db = new DatabaseSync(filename)
    super(db)
    try {
      db.exec('PRAGMA foreign_keys = ON;')
      db.exec('PRAGMA busy_timeout = 5000;')
      if (filename !== ':memory:') db.exec('PRAGMA journal_mode = WAL;')
      db.exec(SCHEMA)
    } catch (error) { db.close(); throw error }
  }
  applyMigrations(migrationsDir) { return applyLanMigrations(this.db, migrationsDir) }
  close() { this.db.close() }
}
