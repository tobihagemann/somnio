// @vitest-environment node
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { writeSectorFile } from '@somnio/core';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { createEditorSectorFsHandler, createMapPictureFsHandler, editorSectorFs } from '../vite.editorFs';

/**
 * The editor's file middleware against a real temp directory. A per-file node environment
 * (not a third vitest config): `npm test`, which CI's `unit-tests` jobs run, must execute these
 * security-relevant assertions, and a separate config would leave them
 * permanently unexecuted while reporting green.
 */

type Handler = ReturnType<typeof createEditorSectorFsHandler>;

const MINIMAL_SECTOR = writeSectorFile(interiorSector('Fresh'));

let root: string;
let handler: Handler;
let server: Server;
let baseURL: string;
let picturesURL: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'somnio-editor-fs-'));
  const sectors = createEditorSectorFsHandler(join(root, 'sectors'));
  const pictures = createMapPictureFsHandler(join(root, 'pictures'));
  handler = (req, res, next) => sectors(req, res, () => pictures(req, res, next));
  server = createServer((req, res) => {
    handler(req, res, () => {
      res.statusCode = 404;
      res.end('unhandled');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  baseURL = `http://127.0.0.1:${port}/__editor/sectors`;
  picturesURL = `http://127.0.0.1:${port}/__editor/map-pictures`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Drives the handler directly with a fake socket, for the cases a real local socket cannot produce. */
function invoke(
  options: {
    url: string;
    method?: string;
    remoteAddress?: string | undefined;
    headers?: Record<string, string>;
    body?: string;
  },
  driven: Handler = handler,
): Promise<{ status: number; body: string }> {
  return new Promise((settle) => {
    const request = Object.assign(new EventEmitter(), {
      url: options.url,
      method: options.method ?? 'GET',
      headers: options.headers ?? {},
      socket: { remoteAddress: options.remoteAddress },
      destroy: () => {},
    }) as unknown as IncomingMessage;
    const chunks: Buffer[] = [];
    const response = {
      statusCode: 200,
      setHeader: () => {},
      end: (data?: string | Buffer) => {
        if (data !== undefined) chunks.push(Buffer.from(data));
        settle({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') });
      },
    };
    driven(request, response as unknown as ServerResponse, () => settle({ status: -1, body: '' }));
    if ((options.method ?? 'GET') === 'PUT') {
      if (options.body !== undefined) request.emit('data', Buffer.from(options.body));
      request.emit('end');
    }
  });
}

describe('list, read, write', () => {
  it('creates a file that does not exist yet — the New Map / Save As path', async () => {
    const put = await fetch(`${baseURL}/${encodeURIComponent('Fresh')}`, {
      method: 'PUT',
      body: MINIMAL_SECTOR,
    });
    expect(put.status).toBe(204);
    expect(readFileSync(join(root, 'sectors', 'Fresh.somnio-sector'), 'utf8')).toBe(MINIMAL_SECTOR);
  });

  it('round-trips a name with a space and an umlaut through percent-encoding', async () => {
    const name = 'Nordwiese Süd';
    const put = await fetch(`${baseURL}/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: MINIMAL_SECTOR,
    });
    expect(put.status).toBe(204);
    const list = (await (await fetch(baseURL)).json()) as string[];
    expect(list).toContain(name);
    const get = await fetch(`${baseURL}/${encodeURIComponent(name)}`);
    expect(get.status).toBe(200);
    expect(await get.text()).toBe(MINIMAL_SECTOR);
  });

  it('lists only .somnio-sector stems', async () => {
    writeFileSync(join(root, 'sectors', 'notes.txt'), 'not a sector');
    const list = (await (await fetch(baseURL)).json()) as string[];
    expect(list).not.toContain('notes');
    expect(list).not.toContain('notes.txt');
  });

  it('answers 404 for a sector that does not exist', async () => {
    const get = await fetch(`${baseURL}/${encodeURIComponent('Missing')}`);
    expect(get.status).toBe(404);
  });

  it('overwrites atomically, leaving no temp file behind', async () => {
    const dimmed = writeSectorFile(interiorSector('Fresh', { brightness: 40 }));
    await fetch(`${baseURL}/${encodeURIComponent('Fresh')}`, { method: 'PUT', body: dimmed });
    expect(readFileSync(join(root, 'sectors', 'Fresh.somnio-sector'), 'utf8')).toBe(dimmed);
    expect(readdirSync(join(root, 'sectors')).filter((entry) => entry.includes('.tmp-'))).toEqual([]);
  });

  it('refuses methods other than GET and PUT', async () => {
    const del = await fetch(`${baseURL}/${encodeURIComponent('Fresh')}`, { method: 'DELETE' });
    expect(del.status).toBe(405);
    const post = await fetch(baseURL, { method: 'POST' });
    expect(post.status).toBe(405);
  });

  it('passes non-editor routes through to the next middleware', async () => {
    expect(await invoke({ url: '/index.html', remoteAddress: '127.0.0.1' })).toEqual({
      status: -1,
      body: '',
    });
  });
});

describe("the maps' pictures", () => {
  /** Bytes no text decoding would leave as they are. */
  const PICTURE = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0xff, 0xfe, 0x80]);

  const picture = (name: string): string => join(root, 'pictures', `${name}.webp`);
  const put = (name: string, body: BodyInit): Promise<Response> => fetch(`${picturesURL}/${encodeURIComponent(name)}`, { method: 'PUT', body });

  it('writes one byte for byte, over the older one, with no temp file left', async () => {
    expect((await put('EdariaSquare', 'older')).status).toBe(204);
    expect((await put('EdariaSquare', PICTURE)).status).toBe(204);
    expect(readFileSync(picture('EdariaSquare'))).toEqual(PICTURE);
    expect(readdirSync(join(root, 'pictures'))).toEqual(['EdariaSquare.webp']);
  });

  it('answers with an error and leaves no temp file where it cannot write', async () => {
    mkdirSync(picture('Blocked'));
    expect((await put('Blocked', PICTURE)).status).toBe(500);
    expect(readdirSync(join(root, 'pictures')).filter((entry) => entry.includes('.tmp-'))).toEqual([]);
  });

  it('refuses any method but PUT', async () => {
    for (const method of ['GET', 'DELETE', 'POST']) expect((await fetch(`${picturesURL}/EdariaSquare`, { method })).status).toBe(405);
  });

  it('refuses another machine and another origin', async () => {
    const refused = [{ remoteAddress: '10.0.0.5' }, { remoteAddress: '127.0.0.1', headers: { 'sec-fetch-site': 'cross-site' } }];
    for (const from of refused) {
      expect((await invoke({ url: '/__editor/map-pictures/Refused', method: 'PUT', body: 'x', ...from })).status).toBe(403);
    }
    expect(readdirSync(join(root, 'pictures'))).not.toContain('Refused.webp');
  });

  it('refuses a name that leads out of its directory, and none at all', async () => {
    writeFileSync(join(root, 'elsewhere.webp'), 'outside content');
    symlinkSync(join(root, 'elsewhere.webp'), picture('Evil'));
    for (const name of ['../elsewhere', 'Evil', '']) expect((await put(name, PICTURE)).status).toBe(400);
    expect(readFileSync(join(root, 'elsewhere.webp'), 'utf8')).toBe('outside content');
  });
});

describe('loopback enforcement', () => {
  it.each(['203.0.113.9', '10.0.0.5', undefined])('rejects remote address %s', async (remoteAddress) => {
    const result = await invoke({ url: '/__editor/sectors', remoteAddress });
    expect(result.status).toBe(403);
  });

  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('accepts loopback %s', async (remoteAddress) => {
    const result = await invoke({ url: '/__editor/sectors', remoteAddress });
    expect(result.status).toBe(200);
  });
});

describe('same-origin enforcement', () => {
  it('rejects a cross-site request even from loopback', async () => {
    const result = await invoke({
      url: '/__editor/sectors',
      remoteAddress: '127.0.0.1',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(result.status).toBe(403);
  });

  it('rejects a same-site (other-origin) request', async () => {
    const result = await invoke({
      url: '/__editor/sectors',
      remoteAddress: '127.0.0.1',
      headers: { 'sec-fetch-site': 'same-site' },
    });
    expect(result.status).toBe(403);
  });

  it('rejects a request whose Origin host does not match Host', async () => {
    const result = await invoke({
      url: '/__editor/sectors',
      remoteAddress: '127.0.0.1',
      headers: { origin: 'http://evil.example', host: 'localhost:17669' },
    });
    expect(result.status).toBe(403);
  });

  it('allows the editor own-origin fetch (Sec-Fetch-Site: same-origin)', async () => {
    const result = await invoke({
      url: '/__editor/sectors',
      remoteAddress: '127.0.0.1',
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    expect(result.status).toBe(200);
  });

  it('allows a user-typed navigation (Sec-Fetch-Site: none)', async () => {
    const result = await invoke({
      url: '/__editor/sectors',
      remoteAddress: '127.0.0.1',
      headers: { 'sec-fetch-site': 'none' },
    });
    expect(result.status).toBe(200);
  });
});

describe('traversal rejection', () => {
  it.each([
    ['encoded traversal', '/__editor/sectors/..%2F..%2Fpackage.json'],
    ['raw traversal', '/__editor/sectors/../../package.json'],
    ['absolute path', '/__editor/sectors/%2Fetc%2Fpasswd'],
    ['backslash', '/__editor/sectors/..%5C..%5Cpackage.json'],
    ['dot-dot name', '/__editor/sectors/..'],
    ['leading dot', '/__editor/sectors/.hidden'],
    ['NUL byte', '/__editor/sectors/evil%00name'],
    ['malformed encoding', '/__editor/sectors/%E0%A4%A'],
  ])('%s is refused', async (_label, url) => {
    const result = await invoke({ url, remoteAddress: '127.0.0.1' });
    expect(result.status).toBe(400);
  });

  it('refuses a symlink escape on an existing path, for reads and writes', async () => {
    const outside = join(root, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'target.somnio-sector'), 'outside content');
    symlinkSync(join(outside, 'target.somnio-sector'), join(root, 'sectors', 'Evil.somnio-sector'));
    const get = await fetch(`${baseURL}/${encodeURIComponent('Evil')}`);
    expect(get.status).toBe(400);
    const put = await fetch(`${baseURL}/${encodeURIComponent('Evil')}`, { method: 'PUT', body: 'x' });
    expect(put.status).toBe(400);
    expect(readFileSync(join(outside, 'target.somnio-sector'), 'utf8')).toBe('outside content');
  });
});

describe('environment gating', () => {
  type Directories = Partial<Record<'SOMNIO_EDITOR_SECTORS_DIR' | 'SOMNIO_MAP_PICTURES_DIR', string>>;

  /** The routes the plugin mounts under these variables, by which of its paths a handler answers. */
  async function mountedRoutes(directories: Directories): Promise<string[]> {
    vi.stubEnv('SOMNIO_EDITOR_SECTORS_DIR', directories.SOMNIO_EDITOR_SECTORS_DIR);
    vi.stubEnv('SOMNIO_MAP_PICTURES_DIR', directories.SOMNIO_MAP_PICTURES_DIR);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const mounted: Handler[] = [];
    const fakeServer = { middlewares: { use: (mountedHandler: Handler) => mounted.push(mountedHandler) } };
    const configureServer = editorSectorFs().configureServer as (server: unknown) => void;
    configureServer(fakeServer);
    const answered = await Promise.all(
      ['sectors', 'map-pictures'].map(async (route) => {
        const answers = await Promise.all(mounted.map((each) => invoke({ url: `/__editor/${route}`, remoteAddress: '127.0.0.1' }, each)));
        return answers.some(({ status }) => status !== -1) ? [route] : [];
      }),
    );
    return answered.flat();
  }

  it('mounts nothing while its variables are unset or empty', async () => {
    expect(await mountedRoutes({})).toEqual([]);
    expect(await mountedRoutes({ SOMNIO_EDITOR_SECTORS_DIR: '', SOMNIO_MAP_PICTURES_DIR: '' })).toEqual([]);
  });

  it('mounts each route by its own variable', async () => {
    expect(await mountedRoutes({ SOMNIO_EDITOR_SECTORS_DIR: join(root, 'gated-sectors') })).toEqual(['sectors']);
    expect(await mountedRoutes({ SOMNIO_MAP_PICTURES_DIR: join(root, 'gated-pictures') })).toEqual(['map-pictures']);
  });
});
