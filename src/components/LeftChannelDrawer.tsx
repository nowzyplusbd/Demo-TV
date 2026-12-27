import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Pin,
  PinOff,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { CategorySummary, Channel } from '../types';
import { ChannelLogo } from './ChannelLogo';

interface LeftChannelDrawerProps {
  open: boolean;
  pinned: boolean;
  channels: Channel[];
  categories: CategorySummary[];
  activeCategory: string;
  searchQuery: string;
  selectedChannel: Channel | null;
  favoriteIds: Set<string>;
  onOpen: () => void;
  onClose: () => void;
  onTogglePin: () => void;
  onCategoryChange: (category: string) => void;
  onSearchChange: (query: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

const RAIL_PREVIEW_LIMIT = 80;
const DRAWER_RENDER_STEP = 120;

export function LeftChannelDrawer({
  open,
  pinned,
  channels,
  categories,
  activeCategory,
  searchQuery,
  selectedChannel,
  favoriteIds,
  onOpen,
  onClose,
  onTogglePin,
  onCategoryChange,
  onSearchChange,
  onSelectChannel,
  onToggleFavorite,
  searchInputRef,
}: LeftChannelDrawerProps) {
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const railActiveRef = useRef<HTMLButtonElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(DRAWER_RENDER_STEP);

  useEffect(() => {
    setVisibleLimit(DRAWER_RENDER_STEP);
    if (listContainerRef.current) {
      listContainerRef.current.scrollTop = 0;
    }
  }, [activeCategory, searchQuery]);

  useEffect(() => {
    if (open && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [open, selectedChannel?.id]);

  useEffect(() => {
    if (!open && railActiveRef.current) {
      railActiveRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'auto',
      });
    }
  }, [open, selectedChannel?.id]);

  const railChannels = useMemo(() => {
    if (channels.length <= RAIL_PREVIEW_LIMIT) return channels;
    if (!selectedChannel) return channels.slice(0, RAIL_PREVIEW_LIMIT);
    const activeIdx = channels.findIndex((c) => c.id === selectedChannel.id);
    if (activeIdx === -1) return channels.slice(0, RAIL_PREVIEW_LIMIT);
    const half = Math.floor(RAIL_PREVIEW_LIMIT / 2);
    const start = Math.max(0, Math.min(activeIdx - half, channels.length - RAIL_PREVIEW_LIMIT));
    return channels.slice(start, start + RAIL_PREVIEW_LIMIT);
  }, [channels, selectedChannel]);

  const displayedChannels = useMemo(() => {
    const activeIdx = selectedChannel
      ? channels.findIndex((c) => c.id === selectedChannel.id)
      : -1;
    const needed = activeIdx >= visibleLimit ? activeIdx + 40 : visibleLimit;
    return channels.slice(0, needed);
  }, [channels, selectedChannel, visibleLimit]);

  const hasMore = displayedChannels.length < channels.length;

  const primaryCategories = useMemo(
    () => categories.filter((c) => !c.isSecondary),
    [categories]
  );
  const secondaryCategories = useMemo(
    () => categories.filter((c) => c.isSecondary),
    [categories]
  );

  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (hasMore && el.scrollTop + el.clientHeight >= el.scrollHeight - 280) {
      setVisibleLimit((prev) => prev + DRAWER_RENDER_STEP);
    }
  };

  return (
    <>
      {/* Collapsed left-side scrollable handle — clicking anywhere expands switcher */}
      {!open && (
        <div
          className="absolute inset-y-0 left-0 z-30 flex flex-col w-12 sm:w-14 bg-gradient-to-r from-[#090B0E]/92 via-[#090B0E]/72 to-transparent backdrop-blur-sm border-r border-white/[0.07] transition-all duration-200 group/rail hover:from-[#090B0E]/95 hover:via-[#090B0E]/82"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onOpen}
            title="Open channel switcher (C)"
            aria-label="Open channel switcher"
            className="flex flex-col items-center justify-center gap-1 py-2.5 shrink-0 border-b border-white/[0.08] text-white/80 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 text-[#F43F5E] transition-transform duration-200 group-hover/rail:translate-x-0.5" />
            <span className="text-[10px] font-medium tracking-tight text-white/75">
              List
            </span>
          </button>

          <div
            className="flex-1 overflow-y-auto no-scrollbar py-2 px-1.5 flex flex-col items-center gap-1.5"
            aria-label="Quick scroll channels"
          >
            {railChannels.map((ch) => {
              const isActive = selectedChannel?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  ref={isActive ? railActiveRef : undefined}
                  type="button"
                  onClick={() => {
                    if (isActive) {
                      onOpen();
                    } else {
                      onSelectChannel(ch);
                      onOpen();
                    }
                  }}
                  title={`${ch.chno}. ${ch.name} — Click to open switcher`}
                  className={`relative w-full flex flex-col items-center gap-0.5 p-1 rounded-lg transition-all duration-150 cursor-pointer ${
                    isActive
                      ? 'bg-[#E11D48]/22 ring-1 ring-[#F43F5E]/60'
                      : 'hover:bg-white/[0.1] opacity-80 hover:opacity-100'
                  }`}
                >
                  <ChannelLogo name={ch.name} src={ch.logo} size="xs" />
                  <span
                    className={`font-mono-tabular text-[9px] leading-none ${
                      isActive ? 'text-white font-semibold' : 'text-white/55'
                    }`}
                  >
                    {ch.chno}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Subtle backdrop click area when overlay drawer is open & unpinned */}
      {open && !pinned && (
        <div
          className="absolute inset-0 z-30 bg-black/30 backdrop-blur-[1px] transition-opacity duration-200"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-hidden="true"
        />
      )}

      {/* Expanded left-side scrollable channel switcher */}
      <aside
        aria-label="Channel switcher"
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-y-0 left-0 z-40 flex flex-col w-[290px] sm:w-[330px] max-w-[88%] bg-[#0D1016]/95 backdrop-blur-md border-r border-white/[0.09] transition-transform duration-200 ease-out ${
          open ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
        }`}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-3 border-b border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-white truncate">
              Channels
            </h2>
            <p className="text-[11px] text-[#8E98A8] font-mono-tabular">
              {channels.length} in {activeCategory === 'All' ? 'all categories' : activeCategory}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onTogglePin}
              title={pinned ? 'Unpin channel list' : 'Keep channel list open'}
              aria-label={pinned ? 'Unpin channel list' : 'Keep channel list open'}
              className={`hidden lg:flex items-center justify-center w-8 h-8 rounded-md transition-colors cursor-pointer ${
                pinned
                  ? 'bg-white/12 text-white'
                  : 'text-[#8E98A8] hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close channel switcher (Esc)"
              aria-label="Close channel switcher"
              className="flex items-center justify-center w-8 h-8 rounded-md text-[#8E98A8] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="px-3 py-2.5 border-b border-white/[0.07] shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8E98A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search channel or number..."
              className="w-full h-9 pl-8.5 pr-8 rounded-lg bg-[#161B23] border border-white/[0.08] text-xs text-white placeholder:text-[#6B7586] focus:outline-none focus:border-[#F43F5E]/60 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8E98A8] hover:text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Category Tabs */}
        <div className="px-3 py-2 border-b border-white/[0.07] shrink-0 overflow-x-auto no-scrollbar flex items-center gap-1.5">
          {['All', 'Favorites', 'Recent', ...primaryCategories.map((c) => c.name), ...secondaryCategories.map((c) => c.name)].map(
            (cat) => {
              const isSelected = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onCategoryChange(cat)}
                  className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#E11D48] text-white'
                      : 'bg-[#161B23] text-[#A0AAB8] hover:text-white hover:bg-[#1E2530]'
                  }`}
                >
                  {cat}
                </button>
              );
            }
          )}
        </div>

        {/* Scrollable Channel List */}
        <div
          ref={listContainerRef}
          onScroll={handleListScroll}
          className="flex-1 overflow-y-auto rail-scroll px-2 py-2 space-y-0.5"
        >
          {displayedChannels.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-xs text-[#8E98A8]">No matching channels found.</p>
              {(searchQuery || activeCategory !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    onCategoryChange('All');
                  }}
                  className="mt-3 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1A2029] text-white hover:bg-[#232B38] transition-colors cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            displayedChannels.map((ch) => {
              const isActive = selectedChannel?.id === ch.id;
              const isFav = favoriteIds.has(ch.id);

              return (
                <div
                  key={ch.id}
                  className={`group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors ${
                    isActive
                      ? 'bg-[#E11D48]/16 ring-1 ring-[#F43F5E]/35'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    ref={isActive ? activeItemRef : undefined}
                    type="button"
                    onClick={() => onSelectChannel(ch)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`font-mono-tabular text-[11px] w-8 text-right shrink-0 ${
                        isActive ? 'text-[#FB7185] font-semibold' : 'text-[#6D7788]'
                      }`}
                    >
                      {String(ch.chno).padStart(2, '0')}
                    </span>
                    <ChannelLogo name={ch.name} src={ch.logo} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-medium truncate ${
                          isActive ? 'text-white' : 'text-[#E1E6EE] group-hover:text-white'
                        }`}
                      >
                        {ch.name}
                      </div>
                      <div className="text-[11px] text-[#7E8899] truncate flex items-center gap-1.5">
                        <span>{ch.group}</span>
                        {isActive && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#FB7185] font-medium">Playing</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(ch.id)}
                    aria-label={isFav ? `Remove ${ch.name} from favorites` : `Add ${ch.name} to favorites`}
                    className={`shrink-0 p-1.5 rounded-md transition-colors cursor-pointer ${
                      isFav
                        ? 'text-amber-400 hover:text-amber-300'
                        : 'text-[#646E7F] opacity-60 group-hover:opacity-100 hover:text-white'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              );
            })
          )}

          {hasMore && (
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + DRAWER_RENDER_STEP)}
              className="w-full py-2 mt-1 text-[11px] font-medium text-[#9DA7B7] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] rounded-md transition-colors cursor-pointer"
            >
              Show more ({channels.length - displayedChannels.length} left)
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
