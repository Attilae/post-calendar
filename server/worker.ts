import { operate } from './store';
import { handleMcp } from './mcp';
import { html, js, css } from '../.sites-runtime/assets';
export { handleMcp };
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers });
// Shared request handler. `owner` is the already-authenticated user (or null);
// `signIn` is where unauthenticated browsers are sent.
export async function handle(
  request: Request,
  db: any,
  owner: string | null,
  signIn: string,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/assets/app.js')
    return new Response(js, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        ...headers,
      },
    });
  if (path === '/assets/app.css')
    return new Response(css, {
      headers: { 'Content-Type': 'text/css; charset=utf-8', ...headers },
    });
  if (path === '/mcp') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin)
      return json({ error: 'Invalid request origin.' }, 403);
    if (request.method !== 'POST')
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    let body;
    try {
      body = await request.json();
    } catch {
      return json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Invalid JSON' },
      });
    }
    const result = await handleMcp(body, db, owner);
    return result ? json(result) : new Response(null, { status: 202 });
  }
  if (!owner) {
    if (path.startsWith('/api/'))
      return json({ error: 'Sign in to view your calendar.', signIn }, 401);
    return Response.redirect(url.origin + signIn, 302);
  }
  if (path === '/api/entries') {
    const operations: Record<string, string> = {
      GET: 'list',
      POST: 'create',
      PATCH: 'update',
      DELETE: 'delete',
    };
    const op = operations[request.method];
    if (!op) return json({ error: 'Method not allowed.' }, 405);
    const origin = request.headers.get('origin');
    if (request.method !== 'GET' && origin && origin !== url.origin)
      return json({ error: 'Invalid request origin.' }, 403);
    try {
      let data = {};
      if (request.method !== 'GET') {
        const text = await request.text();
        if (text.length > 32000)
          return json({ error: 'Entry is too large.' }, 413);
        data = JSON.parse(text);
      }
      return json(await operate(db, owner, op, data));
    } catch (e: any) {
      if (e.issues)
        return json(
          {
            error: e.issues
              .map((i: any) => `${i.path.join('.')}: ${i.message}`)
              .join('; '),
          },
          400,
        );
      if (e instanceof SyntaxError)
        return json({ error: 'Invalid JSON.' }, 400);
      if (e.status) return json({ error: e.message }, e.status);
      console.error('Calendar storage failed', e);
      return json(
        { error: 'Could not save or load the calendar. Please try again.' },
        500,
      );
    }
  }
  if (path === '/')
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        ...headers,
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'",
      },
    });
  return new Response('Not found', { status: 404 });
}
export { headers, json };
// OpenAI Sites entry point (also used by local dev and tests): Sites injects
// the verified identity header and the D1 binding.
export default {
  fetch(request: Request, env: any) {
    return handle(
      request,
      env.DB,
      request.headers.get('oai-authenticated-user-id'),
      '/signin-with-chatgpt?return_to=%2F',
    );
  },
};
