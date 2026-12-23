const DEFAULT_API_ORIGIN = 'https://johny7d-kyum.hf.space';

const PROXIED_EXACT_PATHS = new Set(['/api/v1', '/api/docs', '/health', '/socket.io']);
const PROXIED_PREFIXES = ['/api/v1/', '/socket.io/'];

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ipcity',
  'cf-region',
  'cf-latitude',
  'cf-longitude',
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
const STATIC_ASSET_PREFIXES = ['/assets/', '/audio/', '/avatars/', '/fonts/', '/icons/', '/images/', '/og/'];
const STATIC_ASSET_EXT_RE = /\.(?:css|js|mjs|cjs|map|json|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|mp3|ogg|wav|mp4|webm|pdf|txt|xml|webmanifest|wasm)$/i;
const HTML_EXTENSION_RE = /\.html?$/i;

function isProxiedPath(pathname) {
  if (PROXIED_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return PROXIED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isStaticAssetPath(pathname) {
  return STATIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix)) || STATIC_ASSET_EXT_RE.test(pathname);
}

function assetNotFoundResponse() {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function handleAssetRequest(request, requestUrl, env) {
  if (!env?.ASSETS) {
    return assetNotFoundResponse();
  }

  const pathname = requestUrl.pathname;
  const assetResponse = await env.ASSETS.fetch(request);
  const contentType = (assetResponse.headers.get('content-type') || '').toLowerCase();

  if (isStaticAssetPath(pathname)) {
    // Never serve an HTML SPA shell (or let it be cached as immutable) for a missing
    // CSS/JS/media asset — strict MIME checking rejects text/html stylesheets/scripts.
    if (assetResponse.status === 404 || contentType.startsWith('text/html')) {
      return assetNotFoundResponse();
    }
    return assetResponse;
  }

  if (assetResponse.status !== 404 || HTML_EXTENSION_RE.test(pathname)) {
    return assetResponse;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return assetNotFoundResponse();
  }

  const accept = (request.headers.get('accept') || '').toLowerCase();
  if (accept && !accept.includes('text/html') && !accept.includes('*/*')) {
    return assetNotFoundResponse();
  }

  const indexRequest = new Request(new URL('/index.html', requestUrl.origin).toString(), {
    method: request.method,
    headers: request.headers,
  });
  const indexResponse = await env.ASSETS.fetch(indexRequest);
  const headers = new Headers(indexResponse.headers);
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  if (!headers.has('content-type')) {
    headers.set('content-type', 'text/html; charset=utf-8');
  }
  return new Response(request.method === 'HEAD' ? null : indexResponse.body, {
    status: indexResponse.status,
    statusText: indexResponse.statusText,
    headers,
  });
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
    return handleAssetRequest(request, requestUrl, env);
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
