import {
  entrySchema,
  updateSchema,
  deleteSchema,
  initialEntries,
} from '../lib/calendar';
export class CalendarError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function seed(db: any, owner: string) {
  if (
    await db
      .prepare('SELECT owner FROM calendar_initialized WHERE owner=?')
      .bind(owner)
      .first()
  )
    return;
  const now = new Date().toISOString();
  const statements = initialEntries.map(({ id, ...data }) =>
    db
      .prepare(
        'INSERT INTO calendar_entries (owner,id,version,data,updated_at) SELECT ?,?,1,?,? WHERE NOT EXISTS (SELECT 1 FROM calendar_initialized WHERE owner=?) ON CONFLICT DO NOTHING',
      )
      .bind(owner, id, JSON.stringify(data), now, owner),
  );
  statements.push(
    db
      .prepare(
        'INSERT INTO calendar_initialized (owner) VALUES (?) ON CONFLICT DO NOTHING',
      )
      .bind(owner),
  );
  await db.batch(statements);
}
function unpack(row: any) {
  return {
    ...JSON.parse(row.data),
    id: row.id,
    version: row.version,
    updatedAt: row.updated_at,
  };
}
export async function operate(
  db: any,
  owner: string,
  operation: string,
  input: unknown = {},
) {
  if (!db) throw new CalendarError('Calendar storage is unavailable.', 503);
  if (operation === 'list') {
    await seed(db, owner);
    const { results } = await db
      .prepare(
        'SELECT id,version,data,updated_at FROM calendar_entries WHERE owner=?',
      )
      .bind(owner)
      .all();
    return {
      timezone: 'Europe/Budapest',
      entries: results
        .map(unpack)
        .sort((a: any, b: any) =>
          ((a.date ?? '9999-12-31') + a.time).localeCompare(
            (b.date ?? '9999-12-31') + b.time,
          ),
        ),
    };
  }
  if (operation === 'create') {
    const data = entrySchema.parse(input);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare(
        'INSERT INTO calendar_entries (owner,id,version,data,updated_at) VALUES (?,?,1,?,?)',
      )
      .bind(owner, id, JSON.stringify(data), now)
      .run();
    return { ...data, id, version: 1, updatedAt: now };
  }
  const parsed =
    operation === 'update'
      ? updateSchema.parse(input)
      : deleteSchema.parse(input);
  const current = await db
    .prepare(
      'SELECT id,version,data,updated_at FROM calendar_entries WHERE owner=? AND id=?',
    )
    .bind(owner, parsed.id)
    .first();
  if (!current || current.version !== parsed.version)
    throw new CalendarError(
      'This entry changed or was removed. Refresh it before saving again.',
      409,
    );
  if (operation === 'delete') {
    const result = await db
      .prepare(
        'DELETE FROM calendar_entries WHERE owner=? AND id=? AND version=?',
      )
      .bind(owner, parsed.id, parsed.version)
      .run();
    if (!result.meta.changes)
      throw new CalendarError(
        'This entry changed. Refresh before deleting.',
        409,
      );
    return { deleted: parsed.id };
  }
  const data = entrySchema.parse({
    ...JSON.parse(current.data),
    ...('changes' in parsed ? (parsed.changes as Record<string, unknown>) : {}),
  });
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      'UPDATE calendar_entries SET data=?, version=version+1, updated_at=? WHERE owner=? AND id=? AND version=?',
    )
    .bind(JSON.stringify(data), now, owner, parsed.id, parsed.version)
    .run();
  if (!result.meta.changes)
    throw new CalendarError(
      'This entry changed. Refresh before saving again.',
      409,
    );
  return {
    ...data,
    id: parsed.id,
    version: parsed.version + 1,
    updatedAt: now,
  };
}
