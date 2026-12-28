import path from 'node:path';

export const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
