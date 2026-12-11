// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import type { UILanguage } from '../shared/types';

interface AboutViewProps {
  lang: UILanguage;
}

export const AboutView: React.FC<AboutViewProps> = ({ lang }) => {
  return (
    <div className="max-w-2xl bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-6 text-slate-100">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-[#D6B56D]/25 border border-[#D6B56D]/50 flex items-center justify-center text-[#D6B56D] font-bold text-xl">
          C
        </div>
        <div>
          <h2 className="text-xl font-bold tracking-tight">Churchly</h2>
          <p className="text-xs text-slate-400">
            {lang === 'ar' ? 'منصة العرض والعبادة الكنسية الحديثة' : 'Modern Church Presentation & Worship Platform'}
          </p>
        </div>
      </div>

      <div className="space-y-4 text-sm text-slate-300">
        <p>
          {lang === 'ar'
            ? 'نظام متكامل واحترافي لإدارة وعرض آيات الكتاب المقدس، الترانيم متعددة اللغات، الوسائط المتعددة، وتحكم البروجكتور المباشر.'
            : 'A modern church presentation and worship management platform for Bible verses, hymns, presentations, and live projection control.'}
        </p>

        <div className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-4 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-400">{lang === 'ar' ? 'اسم التطبيق' : 'Application Name'}</span>
            <span className="font-semibold text-slate-100">Churchly</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">{lang === 'ar' ? 'الإصدار' : 'Version'}</span>
            <span className="font-semibold text-slate-100">1.0.0</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">{lang === 'ar' ? 'المطور / المنشئ' : 'Created & Developed By'}</span>
            <span className="font-semibold text-[#D6B56D]">Jonathan</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">{lang === 'ar' ? 'حقوق النشر' : 'Copyright'}</span>
            <span className="font-semibold text-slate-100">© 2026 Jonathan. All Rights Reserved.</span>
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-[rgba(214,181,109,0.18)] text-center text-xs text-slate-400 space-y-1">
        <p className="font-semibold text-slate-200">Churchly</p>
        <p>Created and developed by Jonathan.</p>
        <p className="text-[#D6B56D]">© 2026 Jonathan. All Rights Reserved.</p>
      </div>
    </div>
  );
};
