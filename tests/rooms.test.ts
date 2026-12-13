import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error: a plain JavaScript serverless function, with no types of its own.
import handler, { checkRoom, STALE } from '../api/rooms.mjs';

/** A fake Upstash: one hash, answering HGETALL, HSET, HDEL, HLEN and HEXISTS over fetch. */
function fakeStore(): Map<string, string> {
  const hash = new Map<string, string>();
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const [cmd, , ...args] = JSON.parse(init.body) as string[];
    let result: unknown = null;
    if (cmd === 'HGETALL') result = [...hash].flat();
    else if (cmd === 'HSET') { hash.set(args[0], args[1]); result = 1; }
    else if (cmd === 'HDEL') { for (const k of args) hash.delete(k); result = args.length; }
    else if (cmd === 'HLEN') result = hash.size;
    else if (cmd === 'HEXISTS') result = hash.has(args[0]) ? 1 : 0;
    return { ok: true, status: 200, json: async () => ({ result }) };
  });
  return hash;
}

function call(method: string, body?: unknown, origin = 'https://club.test') {
  const res = { code: 0, body: undefined as unknown, status(c: number) { this.code = c; return this; }, json(b: unknown) { this.body = b; return this; }, setHeader() {} };
  return (handler as (req: unknown, res: unknown) => Promise<void>)({ method, body, headers: { origin, host: 'club.test' } }, res).then(() => res);
}

describe('notice board', () => {
  beforeEach(() => {
    vi.stubEnv('KV_REST_API_URL', 'https://store.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'test-token');
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('lists a room put up, and forgets it once its host goes quiet', async () => {
    const hash = fakeStore();
    expect((await call('POST', { code: 'ABC234', guest: 'Fox', people: 2, full: false })).code).toBe(200);
    expect((await call('GET')).body).toEqual({ rooms: [{ code: 'ABC234', guest: 'Fox', people: 2, full: false }] });
    const old = JSON.parse(hash.get('ABC234')!);
    hash.set('ABC234', JSON.stringify({ ...old, at: Date.now() - STALE - 1 }));
    expect((await call('GET')).body).toEqual({ rooms: [] });
    expect(hash.size).toBe(0);
  });
  it('takes a room down when its host says it is gone', async () => {
    const hash = fakeStore();
    await call('POST', { code: 'ABC234', guest: 'Fox', people: 1, full: false });
    await call('POST', { code: 'ABC234', gone: true });
    expect(hash.size).toBe(0);
  });
  it('refuses rooms from other sites, and rooms that are not rooms', async () => {
    fakeStore();
    expect((await call('POST', { code: 'ABC234', guest: 'Fox', people: 1, full: false }, 'https://elsewhere.test')).code).toBe(403);
    expect((await call('POST', { code: 'abc', guest: 'Fox', people: 1, full: false })).code).toBe(400);
    expect(checkRoom({ code: 'ABC234', guest: 'Wolf', people: 1, full: false })).toBeNull();
    expect(checkRoom({ code: 'ABC234', guest: 'Fox', people: 0, full: false })).toBeNull();
  });
  it('says so plainly when no store is set up', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    expect((await call('GET')).code).toBe(503);
  });
});
