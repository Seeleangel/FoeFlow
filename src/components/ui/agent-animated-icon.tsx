import { useId } from 'react';
import { cn } from '@/lib/utils';

export interface AgentAnimatedIconProps {
  variant?: 'hero' | 'header';
  active?: boolean;
  className?: string;
}

export function AgentAnimatedIcon({
  variant = 'hero',
  active = false,
  className,
}: AgentAnimatedIconProps) {
  const gradId = useId();
  const isHero = variant === 'hero';

  return (
    <span
      data-active={active ? 'true' : 'false'}
      className={cn(
        isHero
          ? 'relative flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-50 via-white to-amber-50/70 shadow-[0_6px_24px_-4px_rgb(185_28_28/16%),inset_0_1px_0_0_rgb(255_255_255/90%)] ring-1 ring-red-200/70'
          : 'relative flex size-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-red-50 to-amber-50/60 ring-1 ring-red-200/70',
        className
      )}
    >
      {isHero && (
        <span
          aria-hidden="true"
          className="agent-icon-halo pointer-events-none absolute -inset-1 rounded-[18px] bg-red-400/15"
        />
      )}
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn('relative', isHero ? 'size-8' : 'size-4')}
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#b91c1c" />
            <stop offset="55%" stopColor="#dc2626" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
        </defs>

        {/* Flowing manuscript curve */}
        <path
          className="agent-icon-trail"
          d="M5 25.5C9.5 25.5 11 22 15.5 22C19.5 22 21.5 24.5 26 24.5"
          stroke={`url(#${gradId})`}
          strokeWidth={isHero ? 1.75 : 2}
          strokeLinecap="round"
          pathLength={1}
        />

        {/* Editorial fountain-pen nib */}
        <g className="agent-icon-pen">
          <path
            d="M15.8 7.5L21.5 13.2L16.4 20.6L11 21.5L11.9 16.1L15.8 7.5Z"
            stroke={`url(#${gradId})`}
            strokeWidth={isHero ? 1.65 : 1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
          />
          <path
            d="M11 21.5L15.6 16.9"
            stroke={`url(#${gradId})`}
            strokeWidth={isHero ? 1.5 : 1.75}
            strokeLinecap="round"
          />
          <circle cx="16.2" cy="16.3" r="1.15" fill={`url(#${gradId})`} />
        </g>

        {/* Primary 4-point AI star */}
        <path
          className="agent-icon-star-main"
          d="M23.5 5L24.55 7.95L27.5 9L24.55 10.05L23.5 13L22.45 10.05L19.5 9L22.45 7.95L23.5 5Z"
          fill={`url(#${gradId})`}
        />

        {/* Orbiting spark dot */}
        <circle
          className="agent-icon-star-sub"
          cx="8.5"
          cy="10"
          r="1.35"
          fill="#f59e0b"
        />
      </svg>
    </span>
  );
}
