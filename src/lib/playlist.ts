import type { CategorySummary, Channel, PlaylistResponse, StreamKind } from '../types';

export const PLAYLIST_URL =
  'https://raw.githubusercontent.com/saeidrahmanbd/BDIX-IPTV/refs/heads/main/IPTV-Playlist.m3u';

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

function extractAttr(headerLine: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = headerLine.match(new RegExp(`${escaped}="([^"]*)"`, 'i'));
  return match ? match[1].trim() : '';
}

function detectStreamKind(url: string): StreamKind {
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

export function parseM3uPlaylist(rawText: string): PlaylistResponse {
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const channels: Channel[] = [];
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

        channels.push({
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
        });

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
    categories,
    updatedAt: new Date().toISOString(),
    sourceUrl: PLAYLIST_URL,
  };
}

export interface LoadedPlaylistResult {
  data: PlaylistResponse;
  relayAvailable: boolean;
}

export async function loadPlaylistWithFallback(
  forceRefresh = false
): Promise<LoadedPlaylistResult> {
  // Try the backend API first (available on Node/Express hosting).
  // Check Content-Type so static hosts with SPA fallback (like Cloudflare Workers Assets)
  // that return index.html don't crash JSON parsing.
  try {
    const endpoint = forceRefresh ? '/api/playlist?refresh=1' : '/api/playlist';
    const response = await fetch(endpoint, {
      cache: forceRefresh ? 'no-store' : 'default',
      headers: { Accept: 'application/json' },
    });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    if (response.ok && contentType.includes('application/json')) {
      const data = (await response.json()) as PlaylistResponse;
      if (Array.isArray(data.channels) && data.channels.length > 0) {
        return { data, relayAvailable: true };
      }
    }
  } catch {
    // Fall through to direct GitHub fetch for static deployments.
  }

  // Direct client-side fetch from GitHub (supports CORS: Access-Control-Allow-Origin: *).
  const directResponse = await fetch(PLAYLIST_URL, {
    cache: forceRefresh ? 'no-store' : 'default',
    headers: { Accept: 'text/plain,*/*' },
  });

  if (!directResponse.ok) {
    throw new Error(`Unable to load playlist from GitHub (HTTP ${directResponse.status})`);
  }

  const rawText = await directResponse.text();
  const parsed = parseM3uPlaylist(rawText);
  if (parsed.channels.length === 0) {
    throw new Error('The playlist did not contain any valid channels.');
  }

  return { data: parsed, relayAvailable: false };
}
