import { useMemo, useState } from 'react';

interface ChannelLogoProps {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ChannelLogoProps['size']>, string> = {
  xs: 'w-7 h-7 text-[10px] rounded-md',
  sm: 'w-9 h-9 text-[11px] rounded-md',
  md: 'w-11 h-11 text-xs rounded-lg',
  lg: 'w-14 h-14 text-sm rounded-lg',
};

const TINT_CLASSES = [
  'bg-slate-800 text-slate-200',
  'bg-zinc-800 text-zinc-200',
  'bg-stone-800 text-stone-200',
  'bg-neutral-800 text-neutral-200',
  'bg-rose-950/70 text-rose-200',
  'bg-sky-950/70 text-sky-200',
  'bg-amber-950/60 text-amber-200',
  'bg-emerald-950/60 text-emerald-200',
];

function getInitials(name: string): string {
  const cleaned = name
    .replace(/\b(hd|fhd|sd|4k|tv|live|bd|uk|usa|plus)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const source = cleaned || name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return 'TV';
}

function getTintClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return TINT_CLASSES[Math.abs(hash) % TINT_CLASSES.length];
}

export function ChannelLogo({
  name,
  src,
  size = 'sm',
  className = '',
}: ChannelLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initials = useMemo(() => getInitials(name), [name]);
  const tintClass = useMemo(() => getTintClass(name), [name]);

  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <div
      className={`relative shrink-0 overflow-hidden flex items-center justify-center border border-white/[0.08] font-display font-semibold select-none ${
        SIZE_CLASSES[size]
      } ${showImage ? 'bg-[#181D26]' : tintClass} ${className}`}
    >
      {showImage ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src ?? null)}
          className="w-full h-full object-contain p-1"
        />
      ) : (
        <span aria-hidden="true" className="tracking-tight">
          {initials}
        </span>
      )}
    </div>
  );
}
