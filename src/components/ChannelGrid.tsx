import { useEffect, useState } from 'react';
import { Play, Star } from 'lucide-react';
import type { CategorySummary, Channel } from '../types';
import { ChannelLogo } from './ChannelLogo';

interface ChannelGridProps {
  channels: Channel[];
  categories: CategorySummary[];
  activeCategory: string;
  selectedChannel: Channel | null;
  favoriteIds: Set<string>;
  searchQuery: string;
  onCategoryChange: (category: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onToggleFavorite: (channelId: string) => void;
  onResetFilters: () => void;
}

const GRID_PAGE_SIZE = 48;

export function ChannelGrid({
  channels,
  categories,
  activeCategory,
  selectedChannel,
  favoriteIds,
  searchQuery,
  onCategoryChange,
  onSelectChannel,
  onToggleFavorite,
  onResetFilters,
}: ChannelGridProps) {
  const [visibleCount, setVisibleCount] = useState(GRID_PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(GRID_PAGE_SIZE);
  }, [activeCategory, searchQuery]);

  const primaryCategories = categories.filter((c) => !c.isSecondary);
  const secondaryCategories = categories.filter((c) => c.isSecondary);

  const visibleChannels = channels.slice(0, visibleCount);
  const remaining = Math.max(0, channels.length - visibleChannels.length);

  return (
    <section
      id="browse-categories"
      aria-label="Browse channels by category"
      className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 border-t border-white/[0.07]"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-white tracking-tight">
            Browse by category
          </h2>
          <p className="text-sm text-[#8E98A8] mt-1 font-mono-tabular">
            {channels.length} channels shown
            {searchQuery ? ` · Matching "${searchQuery}"` : ''}
          </p>
        </div>

        {(activeCategory !== 'All' || searchQuery) && (
          <button
            type="button"
            onClick={onResetFilters}
            className="self-start sm:self-auto px-3.5 py-2 rounded-lg text-xs font-medium text-[#D1D7E2] bg-[#141920] border border-white/[0.08] hover:bg-[#1B222C] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Show all primary
          </button>
        )}
      </div>

      {/* Interactive Category Segmented Bar */}
      <div className="flex items-center gap-2 overflow-x-auto rail-scroll pb-3 mb-6">
        <button
          type="button"
          onClick={() => onCategoryChange('All')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            activeCategory === 'All'
              ? 'bg-[#E11D48] text-white'
              : 'bg-[#12161D] text-[#A4AEBC] border border-white/[0.07] hover:text-white hover:bg-[#1A202A]'
          }`}
        >
          All Primary
        </button>

        <button
          type="button"
          onClick={() => onCategoryChange('Favorites')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            activeCategory === 'Favorites'
              ? 'bg-[#E11D48] text-white'
              : 'bg-[#12161D] text-[#A4AEBC] border border-white/[0.07] hover:text-white hover:bg-[#1A202A]'
          }`}
        >
          Favorites
          {favoriteIds.size > 0 && (
            <span className="ml-1.5 font-mono-tabular opacity-75">
              {favoriteIds.size}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onCategoryChange('Recent')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            activeCategory === 'Recent'
              ? 'bg-[#E11D48] text-white'
              : 'bg-[#12161D] text-[#A4AEBC] border border-white/[0.07] hover:text-white hover:bg-[#1A202A]'
          }`}
        >
          Recent
        </button>

        <span aria-hidden="true" className="w-px h-5 bg-white/[0.1] shrink-0 mx-0.5" />

        {primaryCategories.map((cat) => (
          <button
            key={cat.name}
            type="button"
            onClick={() => onCategoryChange(cat.name)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeCategory === cat.name
                ? 'bg-[#E11D48] text-white'
                : 'bg-[#12161D] text-[#A4AEBC] border border-white/[0.07] hover:text-white hover:bg-[#1A202A]'
            }`}
          >
            {cat.name}
            <span className="ml-1.5 font-mono-tabular opacity-65">
              {cat.count}
            </span>
          </button>
        ))}

        {secondaryCategories.length > 0 && (
          <>
            <span aria-hidden="true" className="w-px h-5 bg-white/[0.1] shrink-0 mx-0.5" />
            {secondaryCategories.map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => onCategoryChange(cat.name)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeCategory === cat.name
                    ? 'bg-[#E11D48] text-white'
                    : 'bg-[#12161D] text-[#7E8899] border border-white/[0.06] hover:text-white hover:bg-[#1A202A]'
                }`}
              >
                {cat.name}
                <span className="ml-1.5 font-mono-tabular opacity-65">
                  {cat.count}
                </span>
              </button>
            ))}
          </>
        )}
      </div>

      {/* Empty State */}
      {visibleChannels.length === 0 ? (
        <div className="rounded-xl bg-[#11151B] border border-white/[0.07] px-6 py-14 text-center">
          <p className="font-display text-base font-medium text-white">
            {activeCategory === 'Favorites'
              ? 'No favorite channels yet'
              : activeCategory === 'Recent'
              ? 'No recently watched channels'
              : 'No channels match your filter'}
          </p>
          <p className="text-sm text-[#8E98A8] mt-1.5 max-w-md mx-auto">
            {activeCategory === 'Favorites'
              ? 'Tap the star icon on any channel to pin it here for quick access.'
              : 'Try clearing your search or switching to another category.'}
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-5 px-4 py-2 rounded-lg text-xs font-medium bg-[#E11D48] text-white hover:bg-[#F43F5E] transition-colors cursor-pointer"
          >
            Browse all channels
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {visibleChannels.map((ch) => {
              const isActive = selectedChannel?.id === ch.id;
              const isFav = favoriteIds.has(ch.id);

              return (
                <div
                  key={ch.id}
                  className={`group flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                    isActive
                      ? 'bg-[#1A1419] border-[#F43F5E]/45'
                      : 'bg-[#11151B] border-white/[0.07] hover:bg-[#171C24] hover:border-white/[0.14]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch)}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                  >
                    <ChannelLogo name={ch.name} src={ch.logo} size="md" />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium text-white truncate">
                        {ch.name}
                      </h3>
                      <div className="text-xs text-[#8E98A8] mt-0.5 flex items-center gap-1.5 truncate">
                        <span className="font-mono-tabular">Ch {ch.chno}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{ch.group}</span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ch.id)}
                      aria-label={isFav ? `Unfavorite ${ch.name}` : `Favorite ${ch.name}`}
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        isFav
                          ? 'text-amber-400 hover:text-amber-300'
                          : 'text-[#6D7788] hover:text-white'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectChannel(ch)}
                      aria-label={`Watch ${ch.name}`}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#E11D48] text-white'
                          : 'bg-white/[0.06] text-white/80 group-hover:bg-[#E11D48] group-hover:text-white'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {remaining > 0 && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + GRID_PAGE_SIZE)}
                className="px-6 py-2.5 rounded-lg text-sm font-medium text-white bg-[#141920] border border-white/[0.09] hover:bg-[#1C232E] transition-colors cursor-pointer"
              >
                Load more channels ({remaining} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
