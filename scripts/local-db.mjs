import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
export function openDatabase(filename) {
  if (!filename) {
    mkdirSync(new URL('../.sites-runtime/', import.meta.url), {
      recursive: true,
    });
    filename = fileURLToPath(
      new URL('../.sites-runtime/calendar.sqlite', import.meta.url),
    );
  }
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)',
  );
  if (
    !sqlite
      .prepare('SELECT name FROM local_migrations WHERE name=?')
      .get('0000_calendar')
  ) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(
        readFileSync(new URL('drizzle/0000_calendar.sql', root), 'utf8'),
      );
      sqlite
        .prepare('INSERT INTO local_migrations VALUES (?)')
        .run('0000_calendar');
      sqlite.exec('COMMIT');
    } catch (e) {
      sqlite.exec('ROLLBACK');
      throw e;
    }
  }
  class Statement {
    constructor(query, values = []) {
      this.query = query;
      this.values = values;
    }
    bind(...values) {
      return new Statement(this.query, values);
    }
    async first() {
      return sqlite.prepare(this.query).get(...this.values) ?? null;
    }
    async all() {
      return { results: sqlite.prepare(this.query).all(...this.values) };
    }
    async run() {
      const r = sqlite.prepare(this.query).run(...this.values);
      return { meta: { changes: Number(r.changes) } };
    }
  }
  return {
    prepare(q) {
      return new Statement(q);
    },
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = [];
        for (const s of statements) result.push(await s.run());
        sqlite.exec('COMMIT');
        return result;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
    close() {
      sqlite.close();
    },
  };
}
