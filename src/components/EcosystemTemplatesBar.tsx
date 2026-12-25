// © 2026 Jonathan. All Rights Reserved.
// Safe Unified Template Library & JSON Import/Export Foundation (Feature #13).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Layers, Plus, Trash2, Upload } from 'lucide-react';
import { studioFetch } from '../utils/studioApi';
import type { PresentationTheme, UILanguage } from '../shared/types';

type TemplateKind = 'presentation' | 'service_plan' | 'lyric_style' | 'production_scene';

interface EcosystemTpl {
  id: number;
  template_kind: TemplateKind;
  category: string;
  name: string;
  description: string;
  checksum: string;
  payload: Record<string, unknown>;
}

export const EcosystemTemplatesBar: React.FC<{
  lang: UILanguage;
  liveTheme: PresentationTheme;
}> = ({ lang, liveTheme }) => {
  const isAr = lang === 'ar';
  const [templates, setTemplates] = useState<EcosystemTpl[]>([]);
  const [kindFilter, setKindFilter] = useState<TemplateKind | 'all'>('all');
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<TemplateKind>('lyric_style');
  const [newCategory, setNewCategory] = useState('worship');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    const q = kindFilter === 'all' ? '' : `?kind=${encodeURIComponent(kindFilter)}`;
    const res = await fetch(`/api/ecosystem/templates${q}`);
    if (res.ok) setTemplates(await res.json());
  }, [kindFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const saveCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const payload =
      newKind === 'lyric_style'
        ? {
            fontFamily: liveTheme.fontFamily,
            fontSize: liveTheme.fontSize,
            textAlign: liveTheme.textAlign,
            textColor: liveTheme.textColor,
            accentColor: liveTheme.accentColor,
            backgroundColor: liveTheme.backgroundColor,
          }
        : newKind === 'service_plan'
        ? { sections: [{ title: isAr ? 'ترنيم وافتتاح' : 'Opening Worship', durationSec: 600 }] }
        : newKind === 'production_scene'
        ? { layout: 'full_program', lowerThirdEnabled: false, transition: liveTheme.transitionType }
        : { ...liveTheme };
    try {
      await studioFetch('/api/ecosystem/templates', {
        method: 'POST',
        body: JSON.stringify({
          templateKind: newKind,
          category: newCategory,
          name: newName.trim(),
          payload,
        }),
      });
      setNewName('');
      setNotice(isAr ? 'تم حفظ القالب الآمن.' : 'Template saved to library.');
      load();
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await studioFetch('/api/ecosystem/templates/import', {
        method: 'POST',
        body: JSON.stringify({ bundle: parsed }),
      });
      setNotice(isAr ? 'تم استيراد القالب والتحقق من سلامته بنجاح.' : 'Template validated & imported safely.');
      load();
    } catch (err) {
      setNotice((err as Error).message || (isAr ? 'تم رفض ملف القالب غير الآمن.' : 'Unsafe or invalid template rejected.'));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="studio-surface rounded-2xl p-5 space-y-4 mt-5" data-testid="ecosystem-templates-library">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-ink)]" />
            {isAr ? 'مكتبة القوالب الموحدة (تصدير / استيراد آمن)' : 'Unified Templates Library (Safe Import / Export)'}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'احفظ قوالب العرض، خطط الخدمة، أنماط كلمات الترانيم، ومشاهد الاستوديو مع فحص SHA-256.'
              : 'Presentation, service plan, lyric style, and production scene templates with SHA-256 validation.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
            className="studio-input rounded-xl px-2.5 py-1.5 text-xs"
          >
            <option value="all">{isAr ? 'كل الأنواع' : 'All Kinds'}</option>
            <option value="presentation">{isAr ? 'قوالب عرض' : 'Presentation'}</option>
            <option value="service_plan">{isAr ? 'خطط خدمة' : 'Service Plan'}</option>
            <option value="lyric_style">{isAr ? 'أنماط ترانيم' : 'Lyric Style'}</option>
            <option value="production_scene">{isAr ? 'مشاهد إنتاج' : 'Production Scene'}</option>
          </select>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            data-testid="ecosystem-tpl-import-btn"
          >
            <Upload className="w-3.5 h-3.5" />
            {isAr ? 'استيراد JSON' : 'Import JSON'}
          </button>
        </div>
      </div>

      <form onSubmit={saveCurrent} className="flex flex-wrap gap-2 text-xs">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={isAr ? 'اسم القالب الجديد...' : 'New template name...'}
          className="flex-1 min-w-[180px] studio-input rounded-xl px-3 py-2"
          data-testid="ecosystem-tpl-name-input"
        />
        <select value={newKind} onChange={(e) => setNewKind(e.target.value as TemplateKind)} className="studio-input rounded-xl px-2.5 py-2">
          <option value="lyric_style">{isAr ? 'نمط ترانيم' : 'Lyric Style'}</option>
          <option value="presentation">{isAr ? 'قالب عرض' : 'Presentation'}</option>
          <option value="service_plan">{isAr ? 'خطة خدمة' : 'Service Plan'}</option>
          <option value="production_scene">{isAr ? 'مشهد إنتاج' : 'Production Scene'}</option>
        </select>
        <input
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          placeholder={isAr ? 'تصنيف' : 'Category'}
          className="w-28 studio-input rounded-xl px-2.5 py-2"
        />
        <button type="submit" className="studio-btn-primary rounded-xl px-3.5 py-2 font-semibold inline-flex items-center gap-1" data-testid="ecosystem-tpl-save-btn">
          <Plus className="w-3.5 h-3.5" />
          {isAr ? 'حفظ' : 'Save'}
        </button>
      </form>

      {notice && <div className="text-xs text-[var(--accent-ink)]">{notice}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {templates.map((tpl) => (
          <div key={tpl.id} className="studio-well rounded-xl p-3 flex items-center justify-between gap-2 text-xs" data-testid={`ecosystem-tpl-row-${tpl.id}`}>
            <div className="min-w-0">
              <div className="font-bold truncate">{tpl.name}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {tpl.template_kind} · {tpl.category}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={`/api/ecosystem/templates/${tpl.id}/export`}
                className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Export template JSON"
              >
                <Download className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={async () => { await studioFetch(`/api/ecosystem/templates/${tpl.id}`, { method: 'DELETE' }).catch(() => {}); load(); }}
                className="p-1.5 rounded-lg border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)]"
                aria-label="Delete template"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
