import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PLAYLIST_URL =
  'https://raw.githubusercontent.com/saeidrahmanbd/BDIX-IPTV/refs/heads/main/IPTV-Playlist.m3u';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_REDIRECTS = 4;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;

const RELAY_SECRET = crypto.randomBytes(32);

interface ChannelRecord {
  id: string;
  index: number;
  chno: number;
  name: string;
  logo: string;
  group: string;
  url: string;
  country: string;
  language: string;
  streamKind: 'hls' | 'ts' | 'mp4' | 'other';
  isHttps: boolean;
  relayUrl: string;
}

interface CategorySummary {
  name: string;
  count: number;
  isSecondary: boolean;
}

interface CachedPlaylist {
  channels: ChannelRecord[];
  channelById: Map<string, ChannelRecord>;
  categories: CategorySummary[];
  updatedAt: string;
  fetchedAtMs: number;
}

let playlistCache: CachedPlaylist | null = null;
let pendingFetch: Promise<CachedPlaylist> | null = null;

const CATEGORY_PRIORITY: string[] = [
  'Bangladesh',
  'Indian Bangla',
  'Sports',
  'Indian Entertainment',
  'Indian Movies',
  'Indian Music',
  'Kids',
  'Documentaries',
  'International',
  'Pakistani',
  'Religious',
];

const SECONDARY_GROUPS = new Set(['Backup', 'Review']);

function signRelayTarget(targetUrl: string): string {
  return crypto
    .createHmac('sha256', RELAY_SECRET)
    .update(targetUrl)
    .digest('base64url');
}

function verifyRelayTarget(targetUrl: string, signature: string): boolean {
  if (!targetUrl || !signature) return false;
  const expected = signRelayTarget(targetUrl);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function makeSignedSegmentUrl(targetUrl: string): string {
  const encoded = Buffer.from(targetUrl, 'utf8').toString('base64url');
  const sig = signRelayTarget(targetUrl);
  return `/api/relay/seg?u=${encodeURIComponent(encoded)}&s=${encodeURIComponent(sig)}`;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateOrReservedIpv4(ip);
  if (kind === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    const mappedPrefix = '::ffff:';
    if (normalized.startsWith(mappedPrefix)) {
      const v4Part = normalized.slice(mappedPrefix.length);
      if (net.isIP(v4Part) === 4) {
        return isPrivateOrReservedIpv4(v4Part);
      }
      return true;
    }
    return false;
  }
  return true;
}

async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid stream URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Unsupported URL scheme');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Credentials in stream URL are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Disallowed host');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Blocked private address');
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true, verbatim: true });
  if (resolved.length === 0) {
    throw new Error('Could not resolve host');
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Blocked private address');
    }
  }
  return parsed;
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  extraHeaders: Record<string, string> = {}
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await validatePublicHttpUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: '*/*',
        ...extraHeaders,
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: validated.toString() };
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects');
}

function rewriteManifest(manifestText: string, baseUrl: string): string {
  const lines = manifestText.split(/\r?\n/);
  const base = new URL(baseUrl);

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
          try {
            const absolute = new URL(rawUri, base).toString();
            if (!absolute.startsWith('http://') && !absolute.startsWith('https://')) {
              return _match;
            }
            return `URI="${makeSignedSegmentUrl(absolute)}"`;
          } catch {
            return _match;
          }
        });
      }

      try {
        const absolute = new URL(trimmed, base).toString();
        if (!absolute.startsWith('http://') && !absolute.startsWith('https://')) {
          return line;
        }
        return makeSignedSegmentUrl(absolute);
      } catch {
        return line;
      }
    })
    .join('\n');
}

function extractAttr(headerLine: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = headerLine.match(new RegExp(`${escaped}="([^"]*)"`, 'i'));
  return match ? match[1].trim() : '';
}

function detectStreamKind(url: string): 'hls' | 'ts' | 'mp4' | 'other' {
  const lower = url.toLowerCase();
  const pathOnly = lower.split('?')[0].split('#')[0];
  if (pathOnly.endsWith('.m3u8') || pathOnly.endsWith('.m3u') || lower.includes('.m3u8')) {
    return 'hls';
  }
  if (pathOnly.endsWith('.ts') || pathOnly.endsWith('.m2ts')) {
    return 'ts';
  }
  if (pathOnly.endsWith('.mp4') || pathOnly.endsWith('.webm')) {
    return 'mp4';
  }
  return 'other';
}

function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function parseM3uPlaylist(rawText: string): CachedPlaylist {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const channels: ChannelRecord[] = [];
  const channelById = new Map<string, ChannelRecord>();
  const groupCounts = new Map<string, number>();

  let currentExtinf: string | null = null;
  let seq = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      currentExtinf = line;
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    if (currentExtinf !== null) {
      const streamUrl = sanitizeHttpUrl(line);
      if (streamUrl) {
        const commaIdx = currentExtinf.lastIndexOf(',');
        const rawTitle = commaIdx >= 0 ? currentExtinf.slice(commaIdx + 1).trim() : '';
        const tvgName = extractAttr(currentExtinf, 'tvg-name');
        const name = rawTitle || tvgName || `Channel ${seq + 1}`;
        const logo = sanitizeHttpUrl(extractAttr(currentExtinf, 'tvg-logo'));
        const rawGroup = extractAttr(currentExtinf, 'group-title');
        const group = rawGroup || 'General';
        const chnoRaw = extractAttr(currentExtinf, 'tvg-chno');
        const parsedChno = Number.parseInt(chnoRaw, 10);
        const chno = Number.isFinite(parsedChno) && parsedChno > 0 ? parsedChno : seq + 1;
        const country = extractAttr(currentExtinf, 'tvg-country').toUpperCase();
        const language = extractAttr(currentExtinf, 'tvg-language').toLowerCase();
        const streamKind = detectStreamKind(streamUrl);
        const id = `ch-${seq}`;

        const record: ChannelRecord = {
          id,
          index: seq,
          chno,
          name,
          logo,
          group,
          url: streamUrl,
          country,
          language,
          streamKind,
          isHttps: streamUrl.startsWith('https://'),
          relayUrl: `/api/relay/channel/${encodeURIComponent(id)}`,
        };

        channels.push(record);
        channelById.set(id, record);
        groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
        seq += 1;
      }
      currentExtinf = null;
    }
  }

  const categories: CategorySummary[] = [...groupCounts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      isSecondary: SECONDARY_GROUPS.has(name),
    }))
    .sort((a, b) => {
      if (a.isSecondary !== b.isSecondary) return a.isSecondary ? 1 : -1;
      const aIdx = CATEGORY_PRIORITY.indexOf(a.name);
      const bIdx = CATEGORY_PRIORITY.indexOf(b.name);
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return b.count - a.count || a.name.localeCompare(b.name);
    });

  return {
    channels,
    channelById,
    categories,
    updatedAt: new Date().toISOString(),
    fetchedAtMs: Date.now(),
  };
}

async function loadPlaylist(forceRefresh = false): Promise<CachedPlaylist> {
  if (
    !forceRefresh &&
    playlistCache &&
    Date.now() - playlistCache.fetchedAtMs < CACHE_TTL_MS
  ) {
    return playlistCache;
  }

  if (pendingFetch && !forceRefresh) {
    return pendingFetch;
  }

  pendingFetch = (async () => {
    const response = await fetch(PLAYLIST_URL, {
      signal: AbortSignal.timeout(15_000),
      headers: {
        'User-Agent': 'AirwaveTV/1.0',
        Accept: 'text/plain,*/*',
      },
    });

    if (!response.ok) {
      throw new Error(`Upstream playlist returned HTTP ${response.status}`);
    }

    const text = await response.text();
    const parsed = parseM3uPlaylist(text);
    if (parsed.channels.length === 0) {
      throw new Error('Parsed playlist contains no playable channels');
    }
    playlistCache = parsed;
    return parsed;
  })();

  try {
    return await pendingFetch;
  } finally {
    pendingFetch = null;
  }
}

async function proxyStreamTarget(
  targetUrl: string,
  req: Request,
  res: Response
): Promise<void> {
  const extraHeaders: Record<string, string> = {};
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    extraHeaders.Range = rangeHeader;
  }

  const { response: upstream, finalUrl } = await fetchWithSafeRedirects(
    targetUrl,
    extraHeaders
  );

  if (!upstream.ok && upstream.status !== 206) {
    res.status(upstream.status === 404 ? 404 : 502).json({
      error: `Upstream stream returned HTTP ${upstream.status}`,
    });
    return;
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  const pathLower = new URL(finalUrl).pathname.toLowerCase();
  const looksLikeManifest =
    pathLower.endsWith('.m3u8') ||
    pathLower.endsWith('.m3u') ||
    contentType.includes('mpegurl') ||
    contentType.includes('vnd.apple.mpegurl');

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (looksLikeManifest) {
    const contentLengthHeader = upstream.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_MANIFEST_BYTES) {
      res.status(502).json({ error: 'Manifest exceeds maximum allowed size' });
      return;
    }

    const bodyText = await upstream.text();
    if (bodyText.length > MAX_MANIFEST_BYTES) {
      res.status(502).json({ error: 'Manifest exceeds maximum allowed size' });
      return;
    }

    if (bodyText.trimStart().startsWith('#EXTM3U')) {
      const rewritten = rewriteManifest(bodyText, finalUrl);
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.send(rewritten);
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', contentType || 'application/octet-stream');
    res.send(bodyText);
    return;
  }

  res.status(upstream.status);
  res.setHeader('Content-Type', contentType || 'video/mp2t');
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  const acceptRanges = upstream.headers.get('accept-ranges');
  if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

  if (!upstream.body) {
    res.end();
    return;
  }

  const reader = upstream.body.getReader();
  const cleanup = () => {
    void reader.cancel().catch(() => undefined);
  };
  req.on('close', cleanup);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const canContinue = res.write(Buffer.from(value));
        if (!canContinue) {
          await new Promise<void>((resolve) => {
            res.once('drain', resolve);
            res.once('close', resolve);
          });
        }
      }
    }
    res.end();
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Stream interrupted' });
    } else {
      res.end();
    }
  } finally {
    req.off('close', cleanup);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/playlist', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const data = await loadPlaylist(forceRefresh);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        channels: data.channels,
        categories: data.categories,
        updatedAt: data.updatedAt,
        sourceUrl: PLAYLIST_URL,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to load playlist';
      if (playlistCache) {
        res.json({
          channels: playlistCache.channels,
          categories: playlistCache.categories,
          updatedAt: playlistCache.updatedAt,
          sourceUrl: PLAYLIST_URL,
        });
        return;
      }
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/relay/channel/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const data = await loadPlaylist(false);
      const channel = data.channelById.get(id);
      if (!channel) {
        res.status(404).json({ error: 'Channel not found' });
        return;
      }
      await proxyStreamTarget(channel.url, req, res);
    } catch (error) {
      if (!res.headersSent) {
        const message =
          error instanceof Error ? error.message : 'Relay request failed';
        res.status(502).json({ error: message });
      } else {
        res.end();
      }
    }
  });

  app.get('/api/relay/seg', async (req: Request, res: Response) => {
    try {
      const encoded = typeof req.query.u === 'string' ? req.query.u : '';
      const sig = typeof req.query.s === 'string' ? req.query.s : '';
      if (!encoded || !sig || encoded.length > 4096) {
        res.status(400).json({ error: 'Invalid relay token' });
        return;
      }
      const targetUrl = Buffer.from(encoded, 'base64url').toString('utf8');
      if (!verifyRelayTarget(targetUrl, sig)) {
        res.status(403).json({ error: 'Unauthorized relay target' });
        return;
      }
      await proxyStreamTarget(targetUrl, req, res);
    } catch (error) {
      if (!res.headersSent) {
        const message =
          error instanceof Error ? error.message : 'Relay segment failed';
        res.status(502).json({ error: message });
      } else {
        res.end();
      }
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Airwave TV listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
