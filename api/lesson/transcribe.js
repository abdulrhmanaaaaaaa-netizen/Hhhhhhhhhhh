// مدخل Vercel: يعيد استخدام نفس كود Cloudflare
import { onRequestPost } from '../../functions/api/lesson/transcribe.js';

export const maxDuration = 300;
export function POST(request) {
  return onRequestPost({ request, env: process.env });
}
