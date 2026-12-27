import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RefreshCw,
  Settings2,
  Star,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CategorySummary,
  Channel,
  PlaybackMode,
  PlayerStatus,
  QualityLevel,
} from '../types';
import { ChannelLogo } from './ChannelLogo';
import { LeftChannelDrawer } from './LeftChannelDrawer';

interface VideoPlayerProps {
  channel: Channel | null;
  channels: Channel[];
  categories: CategorySummary[];
  activeCategory: string;
  searchQuery: string;
  favoriteIds: Set<string>;
  drawerOpen: boolean;
  drawerPinned: boolean;
  theaterMode: boolean;
  relayAvailable: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onTogglePinDrawer: () => void;
  onToggleTheater: () => void;
  onCategoryChange: (category: string) => void;
  onSearchChange: (query: string) => void;
  onSelectChannel: (channel: Channel) => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  onToggleFavorite: (channelId: string) => void;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function VideoPlayer({
  channel,
  channels,
  categories,
  activeCategory,
  searchQuery,
  favoriteIds,
  drawerOpen,
  drawerPinned,
  theaterMode,
  relayAvailable,
  searchInputRef,
  onOpenDrawer,
  onCloseDrawer,
  onTogglePinDrawer,
  onToggleTheater,
  onCategoryChange,
  onSearchChange,
  onSelectChannel,
  onPrevChannel,
  onNextChannel,
  onToggleFavorite,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const autoFallbackAttemptedRef = useRef<string | null>(null);

  const [status, setStatus] = useState<PlayerStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('direct');
  const [retryToken, setRetryToken] = useState(0);

  const [volume, setVolume] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('airwave_volume'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.85;
    } catch {
      return 0.85;
    }
  });
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [qualityLevels, setQualityLevels] = useState<QualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [supportsPip, setSupportsPip] = useState(false);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (status === 'playing' && !drawerOpen && !qualityMenuOpen) {
        setControlsVisible(false);
      }
    }, 2800);
  }, [status, drawerOpen, qualityMenuOpen]);

  useEffect(() => {
    setSupportsPip(
      typeof document !== 'undefined' &&
        'pictureInPictureEnabled' in document &&
        Boolean(document.pictureInPictureEnabled)
    );
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
    try {
      localStorage.setItem('airwave_volume', String(volume));
    } catch {
      // ignore storage errors
    }
  }, [volume, muted]);

  // Reset playback mode intelligently whenever channel changes
  useEffect(() => {
    if (!channel) return;
    autoFallbackAttemptedRef.current = null;
    const isPageHttps = window.location.protocol === 'https:';
    const initialMode: PlaybackMode =
      relayAvailable && isPageHttps && !channel.isHttps ? 'relay' : 'direct';
    setPlaybackMode(initialMode);
    setQualityLevels([]);
    setSelectedLevel(-1);
    setQualityMenuOpen(false);
    setErrorMessage('');
  }, [channel?.id, channel?.isHttps, relayAvailable]);

  // Attach HLS / native stream
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !channel) {
      setStatus('idle');
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const useRelay = relayAvailable && playbackMode === 'relay';
    const sourceUrl = useRelay ? channel.relayUrl : channel.url;
    if (!isSafeHttpUrl(sourceUrl)) {
      setStatus('error');
      setErrorMessage('This channel has an invalid stream address.');
      return;
    }

    if (!relayAvailable && window.location.protocol === 'https:' && !channel.isHttps) {
      setStatus('error');
      setErrorMessage(
        'This channel uses an HTTP-only stream that browsers block on HTTPS pages. Try another channel.'
      );
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMessage('');
    setQualityLevels([]);
    setSelectedLevel(-1);

    const attemptAutoplay = () => {
      if (cancelled || !video) return;
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err: unknown) => {
          if (cancelled) return;
          const errName =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name: string }).name)
              : '';
          if (errName === 'NotAllowedError') {
            video.muted = true;
            setMuted(true);
            video.play().catch(() => {
              if (!cancelled) setStatus('paused');
            });
          } else {
            setStatus('paused');
          }
        });
      }
    };

    const fallbackOrError = (message: string) => {
      if (cancelled) return;
      if (
        relayAvailable &&
        playbackMode === 'direct' &&
        autoFallbackAttemptedRef.current !== channel.id
      ) {
        autoFallbackAttemptedRef.current = channel.id;
        setPlaybackMode('relay');
        return;
      }
      setStatus('error');
      setErrorMessage(message);
    };

    const isDirectMp4 = channel.streamKind === 'mp4';

    if (!isDirectMp4 && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
        maxBufferLength: 20,
        manifestLoadingTimeOut: 12000,
        fragLoadingTimeOut: 15000,
        fragLoadingMaxRetry: 2,
        manifestLoadingMaxRetry: 1,
      });

      hlsRef.current = hls;
      let mediaRecoveredOnce = false;

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (cancelled) return;
        const levels: QualityLevel[] = data.levels
          .map((lvl, idx) => ({
            index: idx,
            height: lvl.height || 0,
            bitrate: lvl.bitrate || 0,
            label: lvl.height
              ? `${lvl.height}p`
              : `${Math.max(1, Math.round((lvl.bitrate || 0) / 1000))} kbps`,
          }))
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
        setQualityLevels(levels);
        attemptAutoplay();
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (cancelled || !data.fatal) return;

        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecoveredOnce) {
          mediaRecoveredOnce = true;
          hls.recoverMediaError();
          return;
        }

        hls.destroy();
        if (hlsRef.current === hls) {
          hlsRef.current = null;
        }

        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          fallbackOrError(
            !relayAvailable || playbackMode === 'relay'
              ? 'This stream is currently offline or blocked by the broadcaster.'
              : 'Direct connection failed — switching to relay or try another channel.'
          );
        } else {
          fallbackOrError('Unable to decode this broadcast stream.');
        }
      });

      hls.loadSource(sourceUrl);
      hls.attachMedia(video);
    } else if (
      video.canPlayType('application/vnd.apple.mpegurl') ||
      isDirectMp4
    ) {
      video.src = sourceUrl;
      video.load();
      attemptAutoplay();
    } else {
      setStatus('error');
      setErrorMessage('Your browser does not support HLS video playback.');
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };
  }, [channel?.id, channel?.url, channel?.relayUrl, channel?.streamKind, playbackMode, relayAvailable, retryToken]);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !channel) return;
    if (video.paused) {
      video.play().catch(() => {
        setStatus('paused');
      });
    } else {
      video.pause();
    }
    showControls();
  }, [channel, showControls]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) {
        setVolume(0.75);
      }
      return next;
    });
    showControls();
  }, [volume, showControls]);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      container.requestFullscreen().catch(() => undefined);
    }
    showControls();
  }, [showControls]);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // ignore PiP rejection
    }
  }, []);

  const handleSelectQuality = (levelIndex: number) => {
    setSelectedLevel(levelIndex);
    setQualityMenuOpen(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
  };

  const handleRetry = (mode?: PlaybackMode) => {
    const targetMode = mode ?? playbackMode;
    autoFallbackAttemptedRef.current = channel?.id ?? null;
    if (targetMode !== playbackMode) {
      setPlaybackMode(targetMode);
    } else {
      setRetryToken((prev) => prev + 1);
    }
  };

  // Global keyboard shortcuts when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (qualityMenuOpen) {
          setQualityMenuOpen(false);
        } else if (drawerOpen) {
          onCloseDrawer();
        }
        return;
      }

      if (isTyping) return;

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        if (drawerOpen) onCloseDrawer();
        else onOpenDrawer();
      } else if (e.key === '/') {
        e.preventDefault();
        onOpenDrawer();
        window.setTimeout(() => {
          searchInputRef.current?.focus();
        }, 60);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        onPrevChannel();
      } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        onNextChannel();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    drawerOpen,
    qualityMenuOpen,
    onOpenDrawer,
    onCloseDrawer,
    onPrevChannel,
    onNextChannel,
    togglePlayPause,
    toggleMute,
    toggleFullscreen,
    searchInputRef,
  ]);

  const isFav = channel ? favoriteIds.has(channel.id) : false;
  const controlsShown = controlsVisible || status !== 'playing' || drawerOpen || qualityMenuOpen;

  return (
    <div
      ref={containerRef}
      onMouseMove={showControls}
      onTouchStart={showControls}
      onClick={() => {
        if (qualityMenuOpen) {
          setQualityMenuOpen(false);
        } else if (status === 'playing' || status === 'paused') {
          togglePlayPause();
        }
      }}
      className={`relative w-full overflow-hidden bg-[#050608] select-none ${
        isFullscreen
          ? 'h-screen w-screen rounded-none'
          : theaterMode
          ? 'h-[clamp(320px,56.25vw,78vh)] rounded-none border-y border-white/[0.08]'
          : 'h-[clamp(300px,54vw,72vh)] rounded-none sm:rounded-xl border border-white/[0.08]'
      }`}
    >
      {/* Video Element */}
      <video
        ref={videoRef}
        playsInline
        autoPlay
        onPlaying={() => setStatus('playing')}
        onPause={() => setStatus((prev) => (prev === 'error' ? prev : 'paused'))}
        onWaiting={() => setStatus((prev) => (prev === 'error' ? prev : 'loading'))}
        onError={() => {
          if (!channel) return;
          if (
            relayAvailable &&
            playbackMode === 'direct' &&
            autoFallbackAttemptedRef.current !== channel.id
          ) {
            autoFallbackAttemptedRef.current = channel.id;
            setPlaybackMode('relay');
            return;
          }
          if (!hlsRef.current) {
            setStatus('error');
            setErrorMessage('Stream failed to load in this browser.');
          }
        }}
        className={`w-full h-full object-contain bg-black transition-[padding] duration-200 ${
          drawerOpen && drawerPinned ? 'lg:pl-[330px]' : ''
        }`}
      />

      {/* Left-side scrollable rail + click-to-open switcher */}
      <LeftChannelDrawer
        open={drawerOpen}
        pinned={drawerPinned}
        channels={channels}
        categories={categories}
        activeCategory={activeCategory}
        searchQuery={searchQuery}
        selectedChannel={channel}
        favoriteIds={favoriteIds}
        onOpen={onOpenDrawer}
        onClose={onCloseDrawer}
        onTogglePin={onTogglePinDrawer}
        onCategoryChange={onCategoryChange}
        onSearchChange={onSearchChange}
        onSelectChannel={onSelectChannel}
        onToggleFavorite={onToggleFavorite}
        searchInputRef={searchInputRef}
      />

      {/* Top Scrim with Active Channel Identity */}
      {channel && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`pointer-events-none absolute top-0 right-0 z-20 flex items-start justify-between gap-4 px-4 sm:px-5 pt-3.5 pb-10 bg-gradient-to-b from-black/80 via-black/35 to-transparent transition-opacity duration-200 ${
            drawerOpen ? 'left-[290px] sm:left-[330px]' : 'left-12 sm:left-14'
          } ${controlsShown ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <ChannelLogo name={channel.name} src={channel.logo} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-display text-sm sm:text-base font-semibold text-white truncate">
                  {channel.name}
                </h1>
              </div>
              <div className="text-[11px] sm:text-xs text-white/75 flex items-center gap-1.5 truncate">
                {status === 'playing' && (
                  <>
                    <span className="inline-flex items-center gap-1 text-[#FB7185] font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F43F5E]" aria-hidden="true" />
                      Live
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="font-mono-tabular">Ch {channel.chno}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{channel.group}</span>
                {playbackMode === 'relay' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Relay</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleFavorite(channel.id)}
            aria-label={isFav ? `Remove ${channel.name} from favorites` : `Save ${channel.name} to favorites`}
            className="pointer-events-auto flex items-center justify-center w-9 h-9 rounded-lg bg-black/45 hover:bg-black/70 text-white/85 hover:text-white border border-white/[0.1] transition-colors shrink-0 cursor-pointer"
          >
            <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
          </button>
        </div>
      )}

      {/* Center Status Overlays (Loading / Error / Empty) */}
      {!channel && (
        <div
          className={`absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center bg-[#090B0E] ${
            drawerOpen && drawerPinned ? 'lg:pl-[330px]' : 'pl-12 sm:pl-14'
          }`}
        >
          <Tv className="w-10 h-10 text-[#6B7586] mb-3" />
          <p className="font-display text-lg font-medium text-white">
            Select a channel to start watching
          </p>
          <p className="text-sm text-[#8E98A8] mt-1">
            Click the left edge rail anytime to scroll and switch channels.
          </p>
        </div>
      )}

      {channel && status === 'loading' && (
        <div
          className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/35 ${
            drawerOpen && drawerPinned ? 'lg:pl-[330px]' : 'pl-12 sm:pl-14'
          }`}
        >
          <Loader2 className="w-8 h-8 text-white animate-spin" />
          <p className="mt-2.5 text-xs font-medium text-white/85">
            Tuning {channel.name}
            {playbackMode === 'relay' ? ' via relay...' : '...'}
          </p>
        </div>
      )}

      {channel && status === 'error' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center bg-[#090B0E]/92 backdrop-blur-sm ${
            drawerOpen && drawerPinned ? 'lg:pl-[330px]' : 'pl-12 sm:pl-14'
          }`}
        >
          <ChannelLogo name={channel.name} src={channel.logo} size="lg" className="mb-3" />
          <h3 className="font-display text-lg font-semibold text-white">
            {channel.name} is unavailable
          </h3>
          <p className="text-xs sm:text-sm text-[#9AA4B4] mt-1 max-w-md">
            {errorMessage || 'Could not load this stream right now.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
            <button
              type="button"
              onClick={() => handleRetry(playbackMode)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[#E11D48] text-white hover:bg-[#F43F5E] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
            {relayAvailable && (
              <button
                type="button"
                onClick={() => handleRetry(playbackMode === 'direct' ? 'relay' : 'direct')}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1A2029] text-[#E5E9F0] border border-white/[0.1] hover:bg-[#232B38] transition-colors cursor-pointer"
              >
                Try {playbackMode === 'direct' ? 'relay mode' : 'direct mode'}
              </button>
            )}
            <button
              type="button"
              onClick={onNextChannel}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-lg text-xs font-medium bg-[#1A2029] text-[#E5E9F0] border border-white/[0.1] hover:bg-[#232B38] transition-colors cursor-pointer"
            >
              Next channel
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Controls Scrim */}
      {channel && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 right-0 z-20 px-3 sm:px-5 pb-3 pt-10 bg-gradient-to-t from-black/88 via-black/48 to-transparent transition-opacity duration-200 ${
            drawerOpen ? 'left-[290px] sm:left-[330px]' : 'left-12 sm:left-14'
          } ${controlsShown ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        >
          <div className="flex items-center justify-between gap-2">
            {/* Left Transport Controls */}
            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={status === 'playing' ? 'Pause' : 'Play'}
                className="flex items-center justify-center w-9 h-9 rounded-lg text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                {status === 'playing' ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onPrevChannel}
                title="Previous channel (Up Arrow)"
                aria-label="Previous channel"
                className="flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onNextChannel}
                title="Next channel (Down Arrow)"
                aria-label="Next channel"
                className="flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 pl-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                  className="flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && muted) setMuted(false);
                  }}
                  aria-label="Volume"
                  className="volume-slider hidden sm:block w-20"
                />
              </div>
            </div>

            {/* Right Utility Controls */}
            <div className="flex items-center gap-1 sm:gap-1.5 relative">
              {relayAvailable && (
                <button
                  type="button"
                  onClick={() => handleRetry(playbackMode === 'direct' ? 'relay' : 'direct')}
                  title="Switch between direct playback and server relay"
                  className="hidden sm:inline-flex items-center px-2.5 h-8 rounded-md text-[11px] font-medium text-white/80 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {playbackMode === 'relay' ? 'Relay' : 'Direct'}
                </button>
              )}

              {qualityLevels.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setQualityMenuOpen((prev) => !prev)}
                    aria-label="Stream quality"
                    className="flex items-center gap-1 px-2 h-9 rounded-lg text-xs font-medium text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                  >
                    <Settings2 className="w-4 h-4" />
                    <span className="hidden md:inline font-mono-tabular text-[11px]">
                      {selectedLevel === -1
                        ? 'Auto'
                        : qualityLevels.find((q) => q.index === selectedLevel)?.label ?? 'Auto'}
                    </span>
                  </button>

                  {qualityMenuOpen && (
                    <div className="absolute right-0 bottom-11 min-w-[130px] rounded-lg bg-[#11151B]/95 backdrop-blur-md border border-white/[0.12] p-1 z-50">
                      <button
                        type="button"
                        onClick={() => handleSelectQuality(-1)}
                        className={`w-full text-left px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                          selectedLevel === -1
                            ? 'bg-[#E11D48] text-white'
                            : 'text-[#D1D7E2] hover:bg-white/[0.08]'
                        }`}
                      >
                        Auto
                      </button>
                      {qualityLevels.map((lvl) => (
                        <button
                          key={lvl.index}
                          type="button"
                          onClick={() => handleSelectQuality(lvl.index)}
                          className={`w-full text-left px-3 py-1.5 rounded-md text-xs font-mono-tabular transition-colors cursor-pointer ${
                            selectedLevel === lvl.index
                              ? 'bg-[#E11D48] text-white'
                              : 'text-[#D1D7E2] hover:bg-white/[0.08]'
                          }`}
                        >
                          {lvl.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {supportsPip && (
                <button
                  type="button"
                  onClick={togglePip}
                  title="Picture in Picture"
                  aria-label="Picture in Picture"
                  className="hidden sm:flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              )}

              {!isFullscreen && (
                <button
                  type="button"
                  onClick={onToggleTheater}
                  title={theaterMode ? 'Default view' : 'Theater mode'}
                  aria-label={theaterMode ? 'Exit theater mode' : 'Enter theater mode'}
                  className="hidden md:flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <RectangleHorizontal className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="flex items-center justify-center w-9 h-9 rounded-lg text-white/85 hover:text-white hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
