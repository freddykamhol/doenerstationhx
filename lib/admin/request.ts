export class InvalidRequest extends Error {
  constructor(public status = 400) { super('Ungültige Anfrage'); }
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
  return Response.json({ error: 'Ungültige Anfrage' }, { status: error instanceof InvalidRequest ? error.status : 400 });
}

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  return site !== 'cross-site' && site !== 'same-site' && (!origin || origin === (process.env.ADMIN_ORIGIN || new URL(req.url).origin));
}
