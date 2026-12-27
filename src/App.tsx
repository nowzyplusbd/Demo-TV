import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ListVideo,
  RefreshCw,
  Star,
} from 'lucide-react';
import type { CategorySummary, Channel, PlaylistResponse } from './types';
import { VideoPlayer } from './components/VideoPlayer';
import { ChannelGrid } from './components/ChannelGrid';
import { ChannelLogo } from './components/ChannelLogo';

const FAVORITES_KEY = 'airwave_favorites';
const RECENTS_KEY = 'airwave_recents';
const LAST_CHANNEL_KEY = 'airwave_last_channel';
const MAX_RECENTS = 30;

function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string>('');

  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPinned, setDrawerPinned] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const [favoriteList, setFavoriteList] = useState<string[]>(() =>
    readStringArray(FAVORITES_KEY)
  );
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    readStringArray(RECENTS_KEY)
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const playerSectionRef = useRef<HTMLElement | null>(null);

  const favoriteIds = useMemo(() => new Set(favoriteList), [favoriteList]);

  const secondaryCategoryNames = useMemo(
    () => new Set(categories.filter((c) => c.isSecondary).map((c) => c.name)),
    [categories]
  );

  const fetchPlaylist = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setLoadError('');

    try {
      const endpoint = forceRefresh ? '/api/playlist?refresh=1' : '/api/playlist';
      const response = await fetch(endpoint);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || `Failed to load playlist (HTTP ${response.status})`);
      }
      const data = (await response.json()) as PlaylistResponse;
      setChannels(data.channels);
      setCategories(data.categories);

      setSelectedChannelId((current) => {
        if (current && data.channels.some((ch) => ch.id === current)) {
          return current;
        }
        try {
          const savedLast = localStorage.getItem(LAST_CHANNEL_KEY);
          if (savedLast && data.channels.some((ch) => ch.id === savedLast)) {
            return savedLast;
          }
        } catch {
          // ignore
        }
        const preferred =
          data.channels.find(
            (ch) => ch.group === 'Bangladesh' && ch.isHttps && ch.streamKind === 'hls'
          ) ||
          data.channels.find((ch) => ch.isHttps && ch.streamKind === 'hls') ||
          data.channels[0];
        return preferred?.id ?? null;
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to fetch the channel playlist.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchPlaylist(false);
  }, [fetchPlaylist]);

  const channelById = useMemo(() => {
    const map = new Map<string, Channel>();
    for (const ch of channels) {
      map.set(ch.id, ch);
    }
    return map;
  }, [channels]);

  const selectedChannel = selectedChannelId
    ? channelById.get(selectedChannelId) ?? null
    : null;

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let pool: Channel[];

    if (activeCategory === 'Favorites') {
      pool = favoriteList
        .map((id) => channelById.get(id))
        .filter((ch): ch is Channel => Boolean(ch));
    } else if (activeCategory === 'Recent') {
      pool = recentIds
        .map((id) => channelById.get(id))
        .filter((ch): ch is Channel => Boolean(ch));
    } else if (activeCategory === 'All') {
      pool = channels.filter((ch) => !secondaryCategoryNames.has(ch.group));
    } else {
      pool = channels.filter((ch) => ch.group === activeCategory);
    }

    if (!q) return pool;

    return pool.filter(
      (ch) =>
        ch.name.toLowerCase().includes(q) ||
        ch.group.toLowerCase().includes(q) ||
        String(ch.chno).includes(q)
    );
  }, [
    channels,
    channelById,
    activeCategory,
    searchQuery,
    favoriteList,
    recentIds,
    secondaryCategoryNames,
  ]);

  const handleSelectChannel = useCallback(
    (ch: Channel, scrollToPlayer = false) => {
      setSelectedChannelId(ch.id);
      try {
        localStorage.setItem(LAST_CHANNEL_KEY, ch.id);
      } catch {
        // ignore
      }
      setRecentIds((prev) => {
        const next = [ch.id, ...prev.filter((id) => id !== ch.id)].slice(0, MAX_RECENTS);
        try {
          localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (!drawerPinned && drawerOpen) {
        setDrawerOpen(false);
      }
      if (scrollToPlayer && playerSectionRef.current) {
        playerSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [drawerOpen, drawerPinned]
  );

  const handleToggleFavorite = useCallback((channelId: string) => {
    setFavoriteList((prev) => {
      const exists = prev.includes(channelId);
      const next = exists
        ? prev.filter((id) => id !== channelId)
        : [channelId, ...prev];
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const navigationPool = filteredChannels.length > 0 ? filteredChannels : channels;

  const handlePrevChannel = useCallback(() => {
    if (navigationPool.length === 0) return;
    const idx = selectedChannel
      ? navigationPool.findIndex((ch) => ch.id === selectedChannel.id)
      : -1;
    const nextIdx = idx <= 0 ? navigationPool.length - 1 : idx - 1;
    handleSelectChannel(navigationPool[nextIdx]);
  }, [navigationPool, selectedChannel, handleSelectChannel]);

  const handleNextChannel = useCallback(() => {
    if (navigationPool.length === 0) return;
    const idx = selectedChannel
      ? navigationPool.findIndex((ch) => ch.id === selectedChannel.id)
      : -1;
    const nextIdx = idx === -1 || idx >= navigationPool.length - 1 ? 0 : idx + 1;
    handleSelectChannel(navigationPool[nextIdx]);
  }, [navigationPool, selectedChannel, handleSelectChannel]);

  const scrollToBrowse = (category?: string) => {
    if (category) {
      setActiveCategory(category);
    }
    const el = document.getElementById('browse-categories');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const resetFilters = () => {
    setActiveCategory('All');
    setSearchQuery('');
  };

  const isSelectedFav = selectedChannel ? favoriteIds.has(selectedChannel.id) : false;

  return (
    <div className="min-h-screen bg-[#090B0E] text-[#F4F6F8] flex flex-col">
      {/* Top Bar — 3 clean zones */}
      <header className="sticky top-0 z-40 h-15 bg-[#090B0E]/92 backdrop-blur-md border-b border-white/[0.07]">
        <div className="h-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <a
            href="#player"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Airwave TV
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#9DA7B7]"
          >
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Live
            </button>
            <button
              type="button"
              onClick={() => scrollToBrowse('All')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Categories
            </button>
            <button
              type="button"
              onClick={() => scrollToBrowse('Favorites')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Favorites
            </button>
            <button
              type="button"
              onClick={() => scrollToBrowse('Recent')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Recent
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#E11D48] text-white hover:bg-[#F43F5E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ListVideo className="w-3.5 h-3.5" />
            <span>Channels</span>
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Player Stage */}
        <section
          id="player"
          ref={playerSectionRef}
          className={
            theaterMode
              ? 'w-full pt-0'
              : 'w-full max-w-[1440px] mx-auto px-0 sm:px-6 lg:px-8 pt-0 sm:pt-5'
          }
        >
          {loading ? (
            <div className="aspect-[16/9] min-h-[300px] max-h-[72vh] rounded-none sm:rounded-xl bg-[#11151B] border border-white/[0.07] animate-pulse flex items-center justify-center">
              <p className="text-sm text-[#8E98A8]">Loading live channel playlist...</p>
            </div>
          ) : loadError && channels.length === 0 ? (
            <div className="aspect-[16/9] min-h-[300px] max-h-[60vh] rounded-none sm:rounded-xl bg-[#11151B] border border-white/[0.08] flex flex-col items-center justify-center px-6 text-center">
              <h1 className="font-display text-xl font-semibold text-white">
                Could not load playlist
              </h1>
              <p className="text-sm text-[#8E98A8] mt-1.5 max-w-md">{loadError}</p>
              <button
                type="button"
                onClick={() => void fetchPlaylist(true)}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#E11D48] text-white hover:bg-[#F43F5E] transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry loading
              </button>
            </div>
          ) : (
            <VideoPlayer
              channel={selectedChannel}
              channels={filteredChannels}
              categories={categories}
              activeCategory={activeCategory}
              searchQuery={searchQuery}
              favoriteIds={favoriteIds}
              drawerOpen={drawerOpen}
              drawerPinned={drawerPinned}
              theaterMode={theaterMode}
              searchInputRef={searchInputRef}
              onOpenDrawer={() => setDrawerOpen(true)}
              onCloseDrawer={() => setDrawerOpen(false)}
              onTogglePinDrawer={() => setDrawerPinned((prev) => !prev)}
              onToggleTheater={() => setTheaterMode((prev) => !prev)}
              onCategoryChange={setActiveCategory}
              onSearchChange={setSearchQuery}
              onSelectChannel={(ch) => handleSelectChannel(ch, false)}
              onPrevChannel={handlePrevChannel}
              onNextChannel={handleNextChannel}
              onToggleFavorite={handleToggleFavorite}
            />
          )}

          {/* Now Playing Info Bar */}
          {selectedChannel && (
            <div
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 ${
                theaterMode
                  ? 'max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8'
                  : 'px-4 sm:px-0'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <ChannelLogo
                  name={selectedChannel.name}
                  src={selectedChannel.logo}
                  size="md"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold text-white truncate">
                    {selectedChannel.name}
                  </h2>
                  <div className="text-xs text-[#8E98A8] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    <span className="font-mono-tabular">
                      Channel {selectedChannel.chno}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedChannel.group}</span>
                    {selectedChannel.country && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{selectedChannel.country}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      Click the left edge of the player to switch channels
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={handlePrevChannel}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-[#12161D] border border-white/[0.08] text-[#D8DEE8] hover:text-white hover:bg-[#1A2029] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  onClick={handleNextChannel}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-[#12161D] border border-white/[0.08] text-[#D8DEE8] hover:text-white hover:bg-[#1A2029] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleFavorite(selectedChannel.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelectedFav
                      ? 'bg-amber-500/12 border-amber-400/35 text-amber-300'
                      : 'bg-[#12161D] border-white/[0.08] text-[#D8DEE8] hover:text-white hover:bg-[#1A2029]'
                  }`}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${isSelectedFav ? 'fill-amber-400 text-amber-400' : ''}`}
                  />
                  {isSelectedFav ? 'Saved' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => void fetchPlaylist(true)}
                  disabled={refreshing}
                  title="Refresh playlist from GitHub"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#12161D] border border-white/[0.08] text-[#9DA7B7] hover:text-white hover:bg-[#1A2029] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Below-Player Category Explorer */}
        {channels.length > 0 && (
          <ChannelGrid
            channels={filteredChannels}
            categories={categories}
            activeCategory={activeCategory}
            selectedChannel={selectedChannel}
            favoriteIds={favoriteIds}
            searchQuery={searchQuery}
            onCategoryChange={setActiveCategory}
            onSelectChannel={(ch) => handleSelectChannel(ch, true)}
            onToggleFavorite={handleToggleFavorite}
            onResetFilters={resetFilters}
          />
        )}
      </main>

      <footer className="border-t border-white/[0.06] py-6">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6E7889]">
          <p>Airwave TV · Live broadcast streams from the BDIX IPTV playlist</p>
          <p className="font-mono-tabular">
            Shortcuts: Up/Down switch · C channels · Space play · M mute · F fullscreen
          </p>
        </div>
      </footer>
    </div>
  );
}
