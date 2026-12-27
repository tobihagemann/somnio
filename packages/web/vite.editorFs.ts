import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { SOMNIO_CONSTANTS } from '@somnio/core';
import { MAP_PICTURE_API_PREFIX, SECTOR_API_PREFIX, isValidSectorName } from './src/editor/sectorName.ts';

/**
 * The editor's localhost file API: list, read, and write `.somnio-sector` files under the
 * directory `SOMNIO_EDITOR_SECTORS_DIR` names. Dev-only by construction — a `configureServer`
 * hook only, never `configurePreviewServer`, so the API cannot exist outside `vite dev`; and
 * inert unless the environment variable is set, so an ordinary `npm run dev` never mounts a
 * filesystem write API at all (the `editor` npm script is what sets it).
 *
 * The default directory is the repo-root `sectors/`, a staging copy rather than the committed
 * fixtures, so an experiment never rewrites the world the image ships; a dev server with
 * `SOMNIO_SECTORS_DIR` pointed there plays what is being authored. That server may be reading
 * these files while the editor writes them; writes are atomic (temp file + rename) so a reader
 * can never observe a truncated sector.
 *
 * There is deliberately no DELETE route: the editor has no in-app delete, and rename uses
 * Save As semantics (write the new name, leave the original), so a destructive filesystem verb
 * would carry risk with no requirement behind it.
 *
 * A second route writes the maps' pictures (`takeMapPictures`) into the directory
 * `SOMNIO_MAP_PICTURES_DIR` names. It stands behind the same guards and is mounted only while that
 * variable is set. It has no way to read, since the client loads the pictures from its asset pack.
 */

const SECTOR_EXTENSION = '.somnio-sector';
const PICTURE_EXTENSION = '.webp';
/** The codec enforces the same cap client-side; both read it from `SOMNIO_CONSTANTS`. A picture is held to it too. */
const MAX_BODY_BYTES = SOMNIO_CONSTANTS.maxSectorFileBytes;

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

type NextFunction = (error?: unknown) => void;
type Handler = (req: IncomingMessage, res: ServerResponse, next: NextFunction) => void;

export function editorSectorFs(): Plugin {
  return {
    name: 'somnio-editor-sector-fs',
    configureServer(server) {
      const { SOMNIO_EDITOR_SECTORS_DIR: sectors, SOMNIO_MAP_PICTURES_DIR: pictures } = process.env;
      if (sectors !== undefined && sectors !== '') server.middlewares.use(createEditorSectorFsHandler(sectors));
      if (pictures !== undefined && pictures !== '') server.middlewares.use(createMapPictureFsHandler(pictures));
    },
  };
}

/**
 * Exported separately from the plugin so the test suite can drive the handler directly
 * against a temp directory, fake sockets included.
 */
export function createEditorSectorFsHandler(root: string): Handler {
  const realRoot = preparedRoot(root);

  return guarded(SECTOR_API_PREFIX, (req, res, encoded) => {
    if (encoded === '') {
      if (req.method !== 'GET') {
        respond(res, 405, 'method not allowed');
        return;
      }
      const stems = readdirSync(realRoot)
        .filter((entry) => entry.endsWith(SECTOR_EXTENSION))
        .map((entry) => entry.slice(0, -SECTOR_EXTENSION.length))
        .sort();
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(stems));
      return;
    }

    const filePath = namedPath(realRoot, encoded, SECTOR_EXTENSION, res);
    if (filePath === undefined) return;
    if (req.method === 'GET') {
      if (!existsSync(filePath)) {
        respond(res, 404, 'sector not found');
        return;
      }
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(readFileSync(filePath));
      return;
    }
    if (req.method === 'PUT') {
      writeBody(req, res, filePath);
      return;
    }
    respond(res, 405, 'method not allowed');
  });
}

/** The route the maps' pictures are written through: PUT per percent-encoded sector name alone. */
export function createMapPictureFsHandler(root: string): Handler {
  const realRoot = preparedRoot(root);

  return guarded(MAP_PICTURE_API_PREFIX, (req, res, encoded) => {
    if (req.method !== 'PUT') {
      respond(res, 405, 'method not allowed');
      return;
    }
    const filePath = namedPath(realRoot, encoded, PICTURE_EXTENSION, res);
    if (filePath !== undefined) writeBody(req, res, filePath);
  });
}

function preparedRoot(root: string): string {
  mkdirSync(root, { recursive: true });
  // Realpath the ROOT once, not each candidate: a file about to be created does not exist yet, so
  // `realpath` on the candidate would ENOENT and make New Map, Save As, and a first picture impossible.
  return realpathSync(root);
}

/**
 * A handler of the requests under `prefix` that come from this machine and from the editor's own page.
 * `handle` gets what follows the prefix, still percent-encoded and empty for the prefix itself.
 */
function guarded(prefix: string, handle: (req: IncomingMessage, res: ServerResponse, encoded: string) => void): Handler {
  return (req, res, next) => {
    const url = req.url ?? '';
    if (url !== prefix && !url.startsWith(`${prefix}/`)) {
      next();
      return;
    }
    // Structural loopback enforcement: Vite binds localhost by default, but `--host` opts out
    // of that default, and this middleware writes files.
    const address = req.socket.remoteAddress;
    if (address === undefined || !LOOPBACK_ADDRESSES.has(address)) {
      respond(res, 403, 'forbidden: loopback only');
      return;
    }
    // A loopback peer address is not an origin: Vite's default CORS admits every localhost-family
    // origin, and a Host-rewriting tunnel makes every client look loopback, so without this a page
    // on another origin could drive the file API. Gate on the origin the browser reports.
    if (!isSameOrigin(req)) {
      respond(res, 403, 'forbidden: cross-origin request');
      return;
    }
    handle(req, res, url.slice(prefix.length + 1));
  };
}

/** The file of the sector an encoded name names, or `undefined` with the refusal sent where it names none in the root. */
function namedPath(realRoot: string, encoded: string, extension: string, res: ServerResponse): string | undefined {
  let name: string;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    respond(res, 400, 'malformed sector name encoding');
    return undefined;
  }
  if (!isValidSectorName(name)) {
    respond(res, 400, 'invalid sector name');
    return undefined;
  }
  const filePath = containedPath(realRoot, `${name}${extension}`);
  if (filePath === undefined) respond(res, 400, 'sector name escapes the directory');
  return filePath;
}

/** Writes the request's body as the file, whole or not at all. */
function writeBody(req: IncomingMessage, res: ServerResponse, filePath: string): void {
  readBody(req, res, (body) => {
    // Atomic: a crashed write must never truncate an authored sector a running server
    // may be about to load. The temp name is unpredictable and opened `wx` (O_CREAT|O_EXCL),
    // so a pre-planted symlink at the temp path cannot redirect the write outside the root.
    const temporary = `${filePath}.tmp-${randomBytes(8).toString('hex')}`;
    try {
      writeFileSync(temporary, body, { flag: 'wx' });
      renameSync(temporary, filePath);
    } catch {
      // The write runs in a stream callback, outside connect's error wrapper: an uncaught
      // throw here (ENOSPC, EROFS, EISDIR, a name the fs rejects) would exit the dev server.
      try {
        unlinkSync(temporary);
      } catch {
        // No temp file to clean up.
      }
      respond(res, 500, 'failed to write the file');
      return;
    }
    res.statusCode = 204;
    res.end();
  });
}

/**
 * Resolves a file name against the realpath'd root and verifies containment — and,
 * only when the candidate already exists, realpaths the candidate too and re-checks, so an
 * existing symlink inside the directory cannot escape it.
 */
function containedPath(realRoot: string, fileName: string): string | undefined {
  const candidate = resolve(realRoot, fileName);
  if (dirname(candidate) !== realRoot) return undefined;
  if (!existsSync(candidate)) return candidate;
  let real: string;
  try {
    real = realpathSync(candidate);
  } catch {
    return undefined;
  }
  return dirname(real) === realRoot ? real : undefined;
}

/**
 * Same-origin gate: `Sec-Fetch-Site` is authoritative when the browser sends it (`same-origin`
 * for the editor's own fetches, `none` for a user typing the URL); otherwise fall back to
 * matching `Origin`'s host against `Host`. A non-browser client (curl) carries no ambient
 * authority, so an absent origin is allowed.
 */
function isSameOrigin(req: IncomingMessage): boolean {
  const headers = req.headers ?? {};
  const site = headers['sec-fetch-site'];
  if (typeof site === 'string') return site === 'same-origin' || site === 'none';
  const origin = headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === headers.host;
  } catch {
    return false;
  }
}

function readBody(req: IncomingMessage, res: ServerResponse, onComplete: (body: Buffer) => void): void {
  const chunks: Buffer[] = [];
  let byteCount = 0;
  let rejected = false;
  req.on('data', (chunk: Buffer) => {
    if (rejected) return;
    byteCount += chunk.length;
    if (byteCount > MAX_BODY_BYTES) {
      rejected = true;
      respond(res, 413, 'file too large');
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('error', () => {
    if (rejected) return;
    rejected = true;
    respond(res, 400, 'request stream error');
  });
  req.on('end', () => {
    if (!rejected) onComplete(Buffer.concat(chunks));
  });
}

function respond(res: ServerResponse, statusCode: number, message: string): void {
  res.statusCode = statusCode;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end(message);
}
