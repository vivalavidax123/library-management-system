import { useState } from 'react';
import { cn } from '../lib/format';

interface BookCoverProps {
  title: string;
  author: string;
  categoryCode?: string;
  coverColor?: string | null;
  coverUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const ARCHIVAL_PALETTES = [
  { bg: '#1B4332', accent: '#D4A359', text: '#F8F5EE' },
  { bg: '#2C3E50', accent: '#E0A44B', text: '#F6F4EF' },
  { bg: '#5C2C2E', accent: '#E4BA78', text: '#FAF6F0' },
  { bg: '#3A4A3E', accent: '#D9A75B', text: '#F7F5EE' },
  { bg: '#3B3154', accent: '#E0B46C', text: '#F7F4FA' },
  { bg: '#244A52', accent: '#E3B064', text: '#F4F8F8' },
  { bg: '#614328', accent: '#E8C589', text: '#FAF6EF' },
  { bg: '#2B3A42', accent: '#C89B54', text: '#F5F7F7' },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function isValidHex(color: string | null | undefined): color is string {
  return typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color);
}

const SIZE_CLASSES: Record<NonNullable<BookCoverProps['size']>, string> = {
  xs: 'w-10 h-14 rounded-md',
  sm: 'w-14 h-20 rounded-md',
  md: 'w-full aspect-[2/3] rounded-lg',
  lg: 'w-full max-w-[260px] aspect-[2/3] rounded-xl',
};

export function BookCover({
  title,
  author,
  categoryCode,
  coverColor,
  coverUrl,
  size = 'md',
  className,
}: BookCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const hash = hashString(`${title}::${author}`);
  const palette = ARCHIVAL_PALETTES[hash % ARCHIVAL_PALETTES.length];
  const bg = isValidHex(coverColor) ? coverColor : palette.bg;
  const accent = palette.accent;
  const patternVariant = hash % 3;

  if (coverUrl && !imgFailed) {
    return (
      <div
        className={cn(
          'relative overflow-hidden border shadow-sm',
          SIZE_CLASSES[size],
          className,
        )}
        style={{ borderColor: 'var(--border-subtle)', backgroundColor: bg }}
      >
        <img
          src={coverUrl}
          alt={`Cover of ${title} by ${author}`}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  const isCompact = size === 'xs' || size === 'sm';
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div
      className={cn(
        'relative overflow-hidden select-none shadow-sm',
        SIZE_CLASSES[size],
        className,
      )}
      style={{
        backgroundColor: bg,
        color: palette.text,
        boxShadow: 'inset 4px 0 0 rgba(0,0,0,0.22), inset -1px 0 0 rgba(255,255,255,0.08)',
      }}
      aria-label={`Archival cover for ${title}`}
    >
      {/* Subtle archival geometric ornament */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
        viewBox="0 0 200 300"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`sheen-${hash}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <rect width="200" height="300" fill={`url(#sheen-${hash})`} />
        {patternVariant === 0 && (
          <>
            <circle cx="165" cy="52" r="56" fill="none" stroke={accent} strokeWidth="1.2" />
            <circle cx="165" cy="52" r="36" fill="none" stroke={accent} strokeWidth="0.8" />
            <line x1="22" y1="242" x2="178" y2="242" stroke={accent} strokeWidth="1" />
          </>
        )}
        {patternVariant === 1 && (
          <>
            <rect
              x="16"
              y="16"
              width="168"
              height="268"
              fill="none"
              stroke={accent}
              strokeWidth="1.1"
            />
            <rect
              x="22"
              y="22"
              width="156"
              height="256"
              fill="none"
              stroke={accent}
              strokeWidth="0.6"
            />
          </>
        )}
        {patternVariant === 2 && (
          <>
            <path
              d="M 24 44 L 176 44 M 24 256 L 176 256 M 100 18 L 112 30 L 100 42 L 88 30 Z"
              fill="none"
              stroke={accent}
              strokeWidth="1"
            />
            <circle cx="100" cy="192" r="46" fill="none" stroke={accent} strokeWidth="0.8" />
          </>
        )}
      </svg>

      {/* Spine crease highlight */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-2"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.3) 0%, rgba(255,255,255,0.14) 60%, transparent 100%)',
        }}
      />

      {isCompact ? (
        <div className="relative flex h-full w-full flex-col items-center justify-center p-1 text-center">
          <span
            className="font-editorial text-xs font-semibold tracking-wider"
            style={{ color: accent }}
          >
            {initials || 'BK'}
          </span>
        </div>
      ) : (
        <div className="relative flex h-full flex-col justify-between p-4 pl-5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-code rounded border px-1.5 py-0.5 text-[10px] tracking-widest uppercase"
              style={{
                borderColor: `${accent}66`,
                color: accent,
                backgroundColor: 'rgba(0,0,0,0.16)',
              }}
            >
              {categoryCode || 'CAT'}
            </span>
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
          </div>

          <div className="my-auto py-2">
            <div
              className="mb-2.5 h-px w-8 opacity-80"
              style={{ backgroundColor: accent }}
            />
            <h3
              className={cn(
                'font-editorial leading-snug font-semibold tracking-tight text-balance',
                size === 'lg' ? 'line-clamp-4 text-xl' : 'line-clamp-3 text-base',
              )}
              style={{ color: palette.text }}
            >
              {title}
            </h3>
          </div>

          <div className="border-t pt-2" style={{ borderColor: `${accent}44` }}>
            <p
              className="truncate text-[11px] font-medium tracking-wide opacity-90"
              style={{ color: palette.text }}
            >
              {author}
            </p>
            <p
              className="font-code mt-0.5 text-[9px] tracking-[0.2em] uppercase opacity-70"
              style={{ color: accent }}
            >
              Athenaeum Press
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
