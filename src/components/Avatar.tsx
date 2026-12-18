import React, { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  speaking?: boolean;
  onClick?: () => void;
}

const SIZES = {
  xs: 'h-7 w-7 text-xs',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-20 w-20 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  online,
  speaking,
  onClick,
}) => {
  const [failed, setFailed] = useState(false);
  const initials = (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const content = (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#ff7aa8]/80 via-[#8b6cff]/80 to-[#ffd37a]/80 font-bold text-[#1a0a2c] ${
        SIZES[size]
      } ${speaking ? 'ring-2 ring-[#8cf5d2] ring-offset-2 ring-offset-[#1d0e32]' : 'ring-1 ring-white/20'}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
      {online && (
        <span
          title="Online now"
          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#1b0d30] bg-[#8cf5d2]"
        />
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`View ${name}'s profile`}
        className="inline-flex shrink-0 rounded-full transition-transform hover:scale-105 focus-visible:outline-none"
      >
        {content}
      </button>
    );
  }
  return content;
};
