import sharp from 'sharp';
import { getSessionUser, checkCsrf, canManageCatalog, sessionInDB } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { boundedBody, invalidRequest } from '@/lib/admin/request';
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from '@/lib/admin/uploads';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { storeAsset } from '@/lib/admin/store';
import { randomToken } from '@/lib/admin/crypto';

const TYPES = new Map([['image/webp', 'webp'], ['image/jpeg', 'jpeg'], ['image/png', 'png']]);
const VIDEOS = new Map([['video/mp4', 'mp4'], ['video/webm', 'webm']]);

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
  if (!consumeLimit('upload:' + s.user.id, 12, 60_000)) return Response.json({ error: 'Zu viele Uploads' }, { status: 429 });
  const contentType = req.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) return Response.json({ error: 'Datei erforderlich' }, { status: 415 });
  let form;
  try {
    const bytes = await boundedBody(req, MAX_VIDEO_BYTES + 16 * 1024);
    form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
  } catch (error) {
    return invalidRequest(error);
  }
  const file = form.get('file');
  if (!file || typeof file === 'string' || form.getAll('file').length !== 1) return Response.json({ error: 'Genau eine Datei erforderlich' }, { status: 400 });
  const isVideo = VIDEOS.has(file.type);
  const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > limit) return Response.json({ error: isVideo ? 'Video maximal 20 MB' : 'Bild maximal 2 MB' }, { status: 413 });
  const tokenHash = s.tokenHash;
  async function save(name: string, data: Buffer, video: boolean) {
    const saved = await storeAsset(name, data, (db) => {
      const current = sessionInDB(db, tokenHash);
      if (!current || !canManageCatalog(current.user)) return false;
      appendLog(db, current.user.username, 'upload', (video ? 'video:' : 'image:') + name,
        video ? 'Produktvideo gespeichert' : 'Produktbild gespeichert');
      return true;
    });
    return saved ? Response.json({ url: '/img/admin/' + name }) : Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (isVideo) {
    const ext = VIDEOS.get(file.type)!;
    const magicOk = ext === 'mp4' ? buffer.subarray(4, 8).toString('ascii') === 'ftyp' : buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (!magicOk) return Response.json({ error: 'Videoformat ungültig' }, { status: 415 });
    const name = randomToken(16) + '.' + ext;
    return save(name, buffer, true);
  }
  const type = TYPES.get(file.type);
  if (!type) return Response.json({ error: 'Nur WebP, JPEG, PNG, MP4 oder WebM erlaubt' }, { status: 415 });
  let output: Buffer;
  try {
    const image = sharp(buffer, { limitInputPixels: 12_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== type || (metadata.pages ?? 1) !== 1) throw new Error('Ungültiges Bild');
    output = await image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).timeout({ seconds: 5 }).toBuffer();
  } catch {
    return Response.json({ error: 'Bild konnte nicht verarbeitet werden' }, { status: 415 });
  }
  if (output.byteLength > MAX_IMAGE_BYTES) return Response.json({ error: 'Bild maximal 2 MB' }, { status: 413 });
  const name = randomToken(16) + '.webp';
  return save(name, output, false);
}
