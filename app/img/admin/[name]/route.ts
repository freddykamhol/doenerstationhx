import { getStoredAsset } from '@/lib/admin/store';

const TYPES: Record<string, string> = { webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' };

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const match = /^[a-f0-9]{32}\.(webp|mp4|webm)$/.exec(name);
  if (!match) return new Response(null, { status: 404 });
  let data;
  try { data = await getStoredAsset(name); }
  catch { return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
  if (!data) return new Response(null, { status: 404 });
  const headers = {
    'Content-Type': TYPES[match[1]], 'Accept-Ranges': 'bytes', 'Content-Length': String(data.length),
    'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff',
  };
  const range = req.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (start > end || start >= data.length) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.length}` } });
    return new Response(new Uint8Array(data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(data), { headers });
}
