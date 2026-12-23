import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './worker.mjs';

const DEFAULT_API_ORIGIN = 'https://johny7d-kyum.hf.space';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare Worker API proxy', () => {
  it('exports only the default ExportedHandler for strict workerd entrypoint validation', async () => {
    const mod = await import('./worker.mjs');
    expect(Object.keys(mod)).toEqual(['default']);
    expect(typeof mod.default.fetch).toBe('function');
  });

  it('proxies only the intended API and Socket.IO paths', async () => {
    const assetsFetch = vi.fn(async () => new Response('<html>spa</html>', { status: 200 }));
    const upstreamFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', upstreamFetch);

    for (const path of ['/api/v1', '/api/v1/auth/login', '/api/docs', '/health', '/socket.io', '/socket.io/']) {
      upstreamFetch.mockClear();
      assetsFetch.mockClear();
      await worker.fetch(new Request(`https://quiz.vebox.uz${path}`), { ASSETS: { fetch: assetsFetch } });
      expect(upstreamFetch, path).toHaveBeenCalledTimes(1);
      expect(assetsFetch, path).not.toHaveBeenCalled();
    }

    for (const path of ['/', '/play', '/api', '/api/v2/health', '/healthz', '/config', '/gradio_api/info', '/socket.io-extra']) {
      upstreamFetch.mockClear();
      assetsFetch.mockClear();
      await worker.fetch(new Request(`https://quiz.vebox.uz${path}`), { ASSETS: { fetch: assetsFetch } });
      expect(assetsFetch, path).toHaveBeenCalledTimes(1);
      expect(upstreamFetch, path).not.toHaveBeenCalled();
    }
  });

  it('forwards API requests same-origin preserving Origin, Cookie, body, query, and returning upstream response verbatim', async () => {
    const upstreamResponse = new Response(JSON.stringify({ accessToken: 'tok' }), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'qb_refresh=abc; Path=/api/v1/auth; HttpOnly; Secure; SameSite=None',
      },
    });
    const upstreamFetch = vi.fn().mockResolvedValue(upstreamResponse);
    vi.stubGlobal('fetch', upstreamFetch);

    const request = new Request('https://quiz.vebox.uz/api/v1/auth/login?next=%2F', {
      method: 'POST',
      headers: {
        host: 'quiz.vebox.uz',
        origin: 'https://quiz.vebox.uz',
        cookie: 'qb_refresh=old',
        'content-type': 'application/json',
        authorization: 'Bearer abc',
        'cf-connecting-ip': '1.2.3.4',
        'cf-ipcountry': 'UZ',
        'cf-ipcity': 'Tashkent',
        'cf-latitude': '41.3111',
        'x-forwarded-for': '5.6.7.8',
      },
      body: JSON.stringify({ email: 'a@example.com', password: 'secret-password' }),
    });

    const response = await worker.fetch(request, {});

    expect(response).toBe(upstreamResponse);
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
    const forwarded = upstreamFetch.mock.calls[0][0];
    expect(forwarded.url).toBe(`${DEFAULT_API_ORIGIN}/api/v1/auth/login?next=%2F`);
    expect(forwarded.method).toBe('POST');
    expect(forwarded.redirect).toBe('manual');
    expect(forwarded.headers.get('origin')).toBe('https://quiz.vebox.uz');
    expect(forwarded.headers.get('cookie')).toBe('qb_refresh=old');
    expect(forwarded.headers.get('authorization')).toBe('Bearer abc');
    expect(forwarded.headers.get('host')).toBeNull();
    expect(forwarded.headers.get('cf-connecting-ip')).toBeNull();
    expect(forwarded.headers.get('cf-ipcountry')).toBeNull();
    expect(forwarded.headers.get('cf-ipcity')).toBeNull();
    expect(forwarded.headers.get('cf-latitude')).toBeNull();
    expect(forwarded.headers.get('x-forwarded-for')).toBeNull();
    expect(await forwarded.text()).toBe(JSON.stringify({ email: 'a@example.com', password: 'secret-password' }));
  });

  it('forwards Socket.IO WebSocket upgrade requests over https:// and normalizes API_ORIGIN', async () => {
    const upgradeResponse = new Response(null, { status: 200 });
    const upstreamFetch = vi.fn().mockResolvedValue(upgradeResponse);
    vi.stubGlobal('fetch', upstreamFetch);

    const request = new Request('https://quiz.vebox.uz/socket.io/?EIO=4&transport=websocket', {
      method: 'GET',
      headers: {
        upgrade: 'websocket',
        connection: 'Upgrade',
        origin: 'https://quiz.vebox.uz',
      },
    });

    const response = await worker.fetch(request, { API_ORIGIN: 'https://custom-space.hf.space/ignored' });

    expect(response).toBe(upgradeResponse);
    const forwarded = upstreamFetch.mock.calls[0][0];
    expect(forwarded.url).toBe('https://custom-space.hf.space/socket.io/?EIO=4&transport=websocket');
    expect(forwarded.headers.get('upgrade')).toBe('websocket');
    expect(forwarded.headers.get('origin')).toBe('https://quiz.vebox.uz');
  });

  it('blocks path traversal, invalid origins, and proxy loops, and returns 502 on upstream failure', async () => {
    const upstreamFetch = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', upstreamFetch);

    const encodedSlashTraversal = await worker.fetch(
      new Request('https://quiz.vebox.uz/api/v1/foo%2f..%2f..%2fgradio_api/info'),
      {},
    );
    expect(encodedSlashTraversal.status).toBe(400);

    const collapsedTraversal = await worker.fetch(
      new Request('https://quiz.vebox.uz/api/v1/%2e%2e/gradio_api/info'),
      {},
    );
    expect(collapsedTraversal.status).toBe(404);

    const malformed = await worker.fetch(new Request('https://quiz.vebox.uz/api/v1/%E0%A4%A'), {});
    expect(malformed.status).toBe(400);

    const loop = await worker.fetch(
      new Request('https://quiz.vebox.uz/api/v1/health'),
      { API_ORIGIN: 'https://quiz.vebox.uz' },
    );
    expect(loop.status).toBe(508);

    const misconfigured = await worker.fetch(
      new Request('https://quiz.vebox.uz/api/v1/health'),
      { API_ORIGIN: 'ftp://invalid.example' },
    );
    expect(misconfigured.status).toBe(500);
    expect(upstreamFetch).not.toHaveBeenCalled();

    const badGateway = await worker.fetch(new Request('https://quiz.vebox.uz/api/v1/health'), {});
    expect(badGateway.status).toBe(502);
  });

  it('returns uncached 404 for missing or HTML-masked static assets and SPA index.html only for page routes', async () => {
    const assetsFetch = vi.fn(async (req) => {
      const url = new URL(req.url);
      if (url.pathname === '/assets/index-ok.css') {
        return new Response('body{}', { status: 200, headers: { 'content-type': 'text/css; charset=utf-8' } });
      }
      if (url.pathname === '/assets/index-poisoned.css') {
        return new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      if (url.pathname === '/index.html') {
        return new Response('<!doctype html><div id="root"></div>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    const okCss = await worker.fetch(new Request('https://quiz.vebox.uz/assets/index-ok.css'), { ASSETS: { fetch: assetsFetch } });
    expect(okCss.status).toBe(200);
    expect(okCss.headers.get('content-type')).toContain('text/css');

    for (const badPath of ['/assets/missing.css', '/assets/missing.js', '/assets/index-poisoned.css', '/images/nope.png']) {
      const res = await worker.fetch(
        new Request(`https://quiz.vebox.uz${badPath}`, { headers: { accept: 'text/css,*/*;q=0.1' } }),
        { ASSETS: { fetch: assetsFetch } },
      );
      expect(res.status, badPath).toBe(404);
      expect(res.headers.get('cache-control'), badPath).toBe('no-store');
      expect(res.headers.get('content-type'), badPath).not.toContain('text/html');
    }

    const spa = await worker.fetch(
      new Request('https://quiz.vebox.uz/create', { headers: { accept: 'text/html,application/xhtml+xml' } }),
      { ASSETS: { fetch: assetsFetch } },
    );
    expect(spa.status).toBe(200);
    expect(spa.headers.get('content-type')).toContain('text/html');
    expect(spa.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(await spa.text()).toContain('id="root"');

    const jsonMiss = await worker.fetch(
      new Request('https://quiz.vebox.uz/unknown-endpoint', { headers: { accept: 'application/json' } }),
      { ASSETS: { fetch: assetsFetch } },
    );
    expect(jsonMiss.status).toBe(404);
  });
});
