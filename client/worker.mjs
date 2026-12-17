const DEFAULT_API_ORIGIN = 'https://johny7d-kyum.hf.space';

const PROXIED_EXACT_PATHS = new Set(['/api/v1', '/api/docs', '/health', '/socket.io']);
const PROXIED_PREFIXES = ['/api/v1/', '/socket.io/'];

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-worker',
  'true-client-ip',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
]);

const DOT_SEGMENT_RE = /(?:^|\/)\.{1,2}(?:\/|$)/;

function isProxiedPath(pathname) {
  if (PROXIED_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return PROXIED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function hasPathTraversal(pathname) {
  if (pathname.includes('\\')) {
    return true;
  }
  const decoded = decodeURIComponent(pathname);
  return decoded.includes('\\') || DOT_SEGMENT_RE.test(decoded);
}

function resolveUpstreamOrigin(env) {
  const raw = (env?.API_ORIGIN || DEFAULT_API_ORIGIN).trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('API_ORIGIN must use http or https');
  }
  return parsed.origin;
}

function buildUpstreamHeaders(incomingHeaders) {
  const headers = new Headers();
  for (const [name, value] of incomingHeaders.entries()) {
    if (!STRIPPED_REQUEST_HEADERS.has(name.toLowerCase())) {
      headers.append(name, value);
    }
  }
  return headers;
}

function jsonError(status, code, message) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

async function handleFetch(request, env) {
  const requestUrl = new URL(request.url);
  if (!isProxiedPath(requestUrl.pathname)) {
    return env?.ASSETS ? env.ASSETS.fetch(request) : new Response(null, { status: 404 });
  }

  let traversal;
  try {
    traversal = hasPathTraversal(requestUrl.pathname);
  } catch {
    return jsonError(400, 'invalid_path', 'Malformed request path.');
  }
  if (traversal) {
    return jsonError(400, 'invalid_path', 'Invalid request path.');
  }

  let upstreamOrigin;
  try {
    upstreamOrigin = resolveUpstreamOrigin(env);
  } catch {
    return jsonError(500, 'proxy_misconfigured', 'The API proxy upstream origin is invalid.');
  }

  if (upstreamOrigin === requestUrl.origin) {
    return jsonError(508, 'proxy_loop', 'The API proxy upstream origin must differ from the site origin.');
  }

  // Always use http(s):// — Cloudflare Workers initiates WebSocket pass-through
  // via fetch() when the request carries Upgrade: websocket and returns the
  // upstream 101 Response (with its webSocket property) unmodified.
  const upstreamUrl = new URL(requestUrl.pathname + requestUrl.search, upstreamOrigin);
  const headers = buildUpstreamHeaders(request.headers);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body !== null;
  const upstreamRequest = new Request(upstreamUrl.toString(), {
    method: request.method,
    headers,
    redirect: 'manual',
    ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
  });

  try {
    return await fetch(upstreamRequest);
  } catch {
    return jsonError(502, 'api_unavailable', 'The QuizBlast API is temporarily unavailable.');
  }
}

export default {
  fetch(request, env) {
    return handleFetch(request, env);
  },
};
