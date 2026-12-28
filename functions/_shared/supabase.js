// تحقق من جلسة Supabase عبر REST. لا نستخدم service_role في أي مكان.

const FALLBACK_URL = 'https://qwaxgxqqsjjevzkhrhsv.supabase.co';
const FALLBACK_KEY = 'sb_publishable_Zg1ImAhd4wgaZDAgtq06NA_wTgNaEnV';

export function supabaseConfig(env) {
  return {
    url: (env?.SUPABASE_URL || FALLBACK_URL).replace(/\/+$/, ''),
    key: env?.SUPABASE_PUBLISHABLE_KEY || FALLBACK_KEY,
  };
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function requireUser(request, env) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const { url, key } = supabaseConfig(env);
  try {
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const user = await response.json();
    return user?.id ? { id: user.id, token, url, key } : null;
  } catch {
    return null;
  }
}

/** استدعاء RPC بجلسة المستخدم نفسه، فتمر سياسات RLS. */
export async function rpc(user, name, args = {}) {
  const response = await fetch(`${user.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: user.key,
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`rpc ${name} failed: ${response.status} ${detail.slice(0, 200)}`);
  }
  return response.json().catch(() => null);
}

/** REST بجلسة المستخدم. */
export async function rest(user, path, options = {}) {
  const response = await fetch(`${user.url}/rest/v1${path}`, {
    ...options,
    headers: {
      apikey: user.key,
      Authorization: `Bearer ${user.token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(`rest ${path} failed: ${response.status}`);
  return payload;
}
