// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import type { UILanguage } from '../shared/types';

interface AboutViewProps {
  lang: UILanguage;
}

export const AboutView: React.FC<AboutViewProps> = ({ lang }) => {
  return (
    <div className="max-w-2xl studio-surface rounded-2xl p-6 space-y-6 text-[var(--text-primary)]">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-primary)]/40 flex items-center justify-center text-[var(--accent-primary)] font-bold text-xl shrink-0">
          C
        </div>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">Churchly</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {lang === 'ar' ? 'منصة العرض والعبادة الكنسية الحديثة' : 'Modern Church Presentation & Worship Platform'}
          </p>
        </div>
      </div>

      <div className="space-y-4 text-sm text-[var(--text-secondary)]">
        <p className="leading-relaxed">
          {lang === 'ar'
            ? 'نظام متكامل واحترافي لإدارة وعرض آيات الكتاب المقدس، الترانيم متعددة اللغات، الوسائط المتعددة، وتحكم البروجكتور المباشر.'
            : 'A modern church presentation and worship management platform for Bible verses, hymns, presentations, and live projection control.'}
        </p>

        <div className="studio-well rounded-xl p-4 space-y-2.5 text-xs">
          <div className="flex justify-between gap-4">
            <span className="text-[var(--text-muted)]">{lang === 'ar' ? 'اسم التطبيق' : 'Application Name'}</span>
            <span className="font-semibold text-[var(--text-primary)]">Churchly</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[var(--text-muted)]">{lang === 'ar' ? 'الإصدار' : 'Version'}</span>
            <span className="font-semibold font-mono-tabular text-[var(--text-primary)]">1.0.0</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[var(--text-muted)]">{lang === 'ar' ? 'المطور / المنشئ' : 'Created & Developed By'}</span>
            <span className="font-semibold text-[var(--accent-primary)]">Jonathan</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[var(--text-muted)]">{lang === 'ar' ? 'حقوق النشر' : 'Copyright'}</span>
            <span className="font-semibold text-[var(--text-primary)]">© 2026 Jonathan. All Rights Reserved.</span>
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-[var(--border-hairline)] text-center text-xs text-[var(--text-muted)] space-y-1">
        <p className="font-semibold text-[var(--text-primary)]">Churchly</p>
        <p>Created and developed by Jonathan.</p>
        <p className="text-[var(--accent-primary)] font-medium">© 2026 Jonathan. All Rights Reserved.</p>
      </div>
    </div>
  );
};
