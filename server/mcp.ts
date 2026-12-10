import { operate } from './store';
export const fields = {
  title: {
    type: 'string',
    description: 'Short description of the planned content.',
  },
  date: {
    type: ['string', 'null'],
    description:
      'YYYY-MM-DD in Europe/Budapest, or null for an unscheduled idea kept in the Ideas panel.',
  },
  time: { type: 'string', description: 'HH:mm, 24-hour Europe/Budapest time.' },
  format: { type: 'string', enum: ['Reel', 'Photo', 'Carousel', 'Story'] },
  status: {
    type: 'string',
    enum: ['Idea', 'Planned', 'Ready', 'Posted', 'Skipped'],
  },
  optional: { type: 'boolean' },
  notes: { type: 'string' },
  caption: { type: 'string' },
  link: {
    type: 'string',
    description: 'HTTP(S) reference or listening link, or empty string.',
  },
  duration: {
    type: ['integer', 'null'],
    description: 'Duration in seconds, or null.',
  },
};
export const tools = [
  {
    name: 'list_calendar_entries',
    description:
      'Read your content calendar. Dates and times use Europe/Budapest. Read before edits to obtain current IDs and versions. This app plans posts; it does not publish to social media.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'create_calendar_entry',
    description:
      'Add a calendar plan. Use optional=true and status=Idea for suggestions. Does not publish content or create a notification.',
    inputSchema: {
      type: 'object',
      properties: fields,
      required: Object.keys(fields),
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'update_calendar_entry',
    description:
      'Update a calendar entry. Read first and use its current version to avoid overwriting changes. Include only the fields to change. Does not publish to social media.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        version: { type: 'integer' },
        changes: {
          type: 'object',
          properties: fields,
          additionalProperties: false,
        },
      },
      required: ['id', 'version', 'changes'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'delete_calendar_entry',
    description:
      'Remove an explicitly requested calendar entry using its current version. Set status=Skipped instead when preserving history is appropriate.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, version: { type: 'integer' } },
      required: ['id', 'version'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];
export async function handleMcp(body: any, db: any, owner: string | null) {
  const response = (result: unknown) => ({
    jsonrpc: '2.0',
    id: body?.id ?? null,
    result,
  });
  if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string')
    return {
      jsonrpc: '2.0',
      id: body?.id ?? null,
      error: { code: -32600, message: 'Invalid request' },
    };
  if (body.method === 'server/discover')
    return response({
      supportedVersions: ['2026-07-28'],
      capabilities: { tools: {} },
      serverInfo: { name: 'quiet-signal-calendar', version: '1.0.0' },
    });
  if (body.method === 'initialize')
    return response({
      protocolVersion: [
        '2026-07-28',
        '2025-11-25',
        '2025-06-18',
        '2025-03-26',
        '2024-11-05',
      ].includes(body.params?.protocolVersion)
        ? body.params.protocolVersion
        : '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'quiet-signal-calendar', version: '1.0.0' },
    });
  if (body.method.startsWith('notifications/')) return null;
  if (body.method === 'ping') return response({});
  if (body.method === 'tools/list') return response({ tools });
  if (body.method !== 'tools/call')
    return {
      jsonrpc: '2.0',
      id: body.id ?? null,
      error: { code: -32601, message: 'Unknown method' },
    };
  if (!owner)
    return response({
      isError: true,
      content: [{ type: 'text', text: 'Sign in to use your calendar.' }],
    });
  const operations: Record<string, string> = {
    list_calendar_entries: 'list',
    create_calendar_entry: 'create',
    update_calendar_entry: 'update',
    delete_calendar_entry: 'delete',
  };
  const op = operations[body.params?.name];
  if (!op)
    return response({
      isError: true,
      content: [{ type: 'text', text: 'Unknown calendar tool.' }],
    });
  try {
    const result = await operate(db, owner, op, body.params?.arguments ?? {});
    return response({
      content: [{ type: 'text', text: JSON.stringify(result) }],
    });
  } catch (e: any) {
    return response({
      isError: true,
      content: [
        {
          type: 'text',
          text: e.issues
            ? e.issues
                .map((i: any) => `${i.path.join('.')}: ${i.message}`)
                .join('; ')
            : e.status
              ? e.message
              : 'Calendar storage request failed. Please retry.',
        },
      ],
    });
  }
}
