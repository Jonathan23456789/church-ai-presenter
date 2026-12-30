// © 2026 Jonathan. All Rights Reserved.
// Group 6 (#36-#40): Unified Paired-Device Workspace mode bar linking Confidence Monitor,
// Speaker Notes & Timer, Musician Stage, Presenter Remote, and Audience QR Companion.
import React from 'react';
import { Monitor, Music, Smartphone, Users } from 'lucide-react';

interface UnifiedDeviceBarProps {
  active: 'speaker' | 'musician' | 'remote';
  lang?: 'ar' | 'en';
  roomSlug?: string;
}

export const UnifiedDeviceBar: React.FC<UnifiedDeviceBarProps> = ({ active, lang = 'ar', roomSlug }) => {
  const isAr = lang === 'ar';
  const roomQuery =
    roomSlug && roomSlug !== 'main-sanctuary' ? `room=${encodeURIComponent(roomSlug)}` : '';
  const items: Array<{ id: string; href: string; label: string; icon: typeof Monitor; isActive: boolean }> = [
    {
      id: 'speaker',
      href: roomQuery ? `/stage?${roomQuery}` : '/stage',
      label: isAr ? 'شاشة المنصة' : 'Stage & Timer',
      icon: Monitor,
      isActive: active === 'speaker',
    },
    {
      id: 'musician',
      href: roomQuery ? `/stage?mode=musician&${roomQuery}` : '/stage?mode=musician',
      label: isAr ? 'الموسيقيين' : 'Musician',
      icon: Music,
      isActive: active === 'musician',
    },
    {
      id: 'remote',
      href: '/remote',
      label: isAr ? 'ريموت التحكم' : 'Remote',
      icon: Smartphone,
      isActive: active === 'remote',
    },
    {
      id: 'audience',
      href: '/audience',
      label: isAr ? 'الجماعة' : 'Audience',
      icon: Users,
      isActive: false,
    },
  ];

  return (
    <div
      data-testid="unified-device-bar"
      className="flex flex-wrap items-center gap-1.5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <a
            key={item.id}
            href={item.href}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-colors ${
              item.isActive
                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </a>
        );
      })}
    </div>
  );
};
