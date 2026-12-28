export class InvalidRequest extends Error {
  constructor(public status = 400, message = 'Ungültige Anfrage') { super(message); }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function boundedBody(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(req.headers.get('content-length')) > limit) throw new InvalidRequest(413);
  if (!req.body) throw new InvalidRequest();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new InvalidRequest(413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readJson(req: Request, limit = 128 * 1024) {
  if (!sameOrigin(req)) throw new InvalidRequest(403);
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new InvalidRequest(415);
  }
  const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await boundedBody(req, limit)));
  if (!isRecord(body)) throw new InvalidRequest();
  return body;
}

export function invalidRequest(error: unknown) {
  const status = error instanceof InvalidRequest ? error.status : 400;
  if (status === 403) {
    return Response.json({ error: 'Diese Anfrage wurde für die aktuelle Website-Adresse blockiert.' }, { status });
  }
  return Response.json({ error: error instanceof InvalidRequest ? error.message : 'Ungültige Anfrage' }, { status });
}

export function configuredAdminOrigin(): string | null | undefined {
  const value = process.env.ADMIN_ORIGIN?.trim();
  if (!value) return undefined;
  if (!/^https?:\/\/[^/\s?#]+\/?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password || url.pathname !== '/' ? null : url.origin;
  } catch { return null; }
}

const shopHost = 'doenerstation-hoexter.de';

export function sameOrigin(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const configured = configuredAdminOrigin();
  if (configured !== undefined) return origin === configured;

  // Plesk may construct the request URL using the internal HTTP origin.
  const host = req.headers.get('host')?.toLowerCase();
  const expected = process.env.NODE_ENV === 'production' && (host === shopHost || host === shopHost + ':443')
    ? 'https://' + shopHost
    : new URL(req.url).origin;
  return origin === expected;
}
