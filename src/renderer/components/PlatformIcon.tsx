// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
import React from 'react';
import type { PlatformId } from '../../shared/types';
import { PLATFORMS } from '../../shared/platforms';

interface PlatformIconProps {
  platform: PlatformId;
  size?: number;
}

export const PlatformIcon: React.FC<PlatformIconProps> = ({ platform, size = 20 }) => {
  const meta = PLATFORMS[platform];
  const color = meta?.color || '#0b8f7e';

  switch (platform) {
    case 'zalo':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <path
            d="M6.5 8h6.2l-5.8 7.6h6.4"
            stroke="#fff"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="17.2" cy="14.5" r="2.1" stroke="#fff" strokeWidth="1.9" />
        </svg>
      );
    case 'messenger':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <path
            d="M12 5.5c-3.9 0-7 2.8-7 6.3 0 2 1 3.8 2.6 4.9V19l2.4-1.3c.6.2 1.3.3 2 .3 3.9 0 7-2.8 7-6.3S15.9 5.5 12 5.5Z"
            fill="#fff"
          />
          <path
            d="m8.6 13.5 2.3-2.5 1.9 1.6 2.6-2.5-2.3 3.3-1.9-1.5-2.6 1.6Z"
            fill={color}
          />
        </svg>
      );
    case 'telegram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <path
            d="M18.2 6.8 5.8 11.6c-.8.3-.8 1-.1 1.2l3.1 1 1.2 3.8c.2.5.4.6.8.3l1.9-1.7 3.3 2.4c.6.4 1.1.2 1.3-.6l2.1-9.9c.2-.9-.3-1.5-1.2-1.3Z"
            fill="#fff"
          />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <path
            d="M12 5.5a6.4 6.4 0 0 0-5.5 9.7L5.7 18.5l3.4-.9A6.4 6.4 0 1 0 12 5.5Z"
            stroke="#fff"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M9.7 9.6c.2-.4.4-.4.6-.4h.5c.2 0 .4.1.5.4l.6 1.3c.1.2 0 .4-.1.5l-.4.5c.5.9 1.2 1.6 2.1 2.1l.5-.4c.1-.1.3-.2.5-.1l1.3.6c.3.1.4.3.4.5v.5c0 .3-.2.6-.5.7-.5.2-1.4.2-2.8-.4-1.4-.6-2.8-2-3.4-3.4-.6-1.4-.6-2.3-.3-2.8Z"
            fill="#fff"
          />
        </svg>
      );
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <rect x="6" y="6" width="12" height="12" rx="3.5" stroke="#fff" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="2.8" stroke="#fff" strokeWidth="1.8" />
          <circle cx="15.8" cy="8.2" r="1" fill="#fff" />
        </svg>
      );
    case 'zalo_pc':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect width="24" height="24" rx="7" fill={color} />
          <path
            d="M12 5.5 17.5 8v4.3c0 3.2-2.3 5.7-5.5 6.4-3.2-.7-5.5-3.2-5.5-6.4V8L12 5.5Z"
            stroke="#fff"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="m9.7 12.1 1.6 1.6 3.2-3.2"
            stroke="#fff"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};
