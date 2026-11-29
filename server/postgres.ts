import { neon } from '@neondatabase/serverless';

// Adapter exposing the small D1-style API that server/store.ts uses
// (prepare/bind/first/all/run/batch) on top of Neon's HTTP driver.
// store.ts keeps its SQL portable between SQLite and Postgres; only the
// `?` placeholders need translating to `$1, $2, …`.

const schema = [
  `CREATE TABLE IF NOT EXISTS calendar_entries (
    owner text NOT NULL,
    id text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    data text NOT NULL,
    updated_at text NOT NULL,
    PRIMARY KEY (owner, id)
  )`,
  'CREATE TABLE IF NOT EXISTS calendar_initialized (owner text PRIMARY KEY NOT NULL)',
];

const toPg = (query: string) => {
  let i = 0;
  return query.replace(/\?/g, () => '$' + ++i);
};

export function neonDatabase(url: string) {
  const sql = neon(url, { fullResults: true });
  let ready: Promise<unknown> | undefined;
  const ensureSchema = () => {
    ready ??= sql.transaction(schema.map((q) => sql.query(q))).catch((e) => {
      ready = undefined;
      throw e;
    });
    return ready;
  };
  class Statement {
    constructor(
      readonly query: string,
      readonly values: unknown[] = [],
    ) {}
    bind(...values: unknown[]) {
      return new Statement(this.query, values);
    }
    pending() {
      return sql.query(toPg(this.query), this.values);
    }
    async first() {
      await ensureSchema();
      return (await this.pending()).rows[0] ?? null;
    }
    async all() {
      await ensureSchema();
      return { results: (await this.pending()).rows };
    }
    async run() {
      await ensureSchema();
      return { meta: { changes: (await this.pending()).rowCount ?? 0 } };
    }
  }
  return {
    prepare(query: string) {
      return new Statement(query);
    },
    async batch(statements: Statement[]) {
      await ensureSchema();
      const results = await sql.transaction(statements.map((s) => s.pending()));
      return results.map((r) => ({ meta: { changes: r.rowCount ?? 0 } }));
    },
  };
}
