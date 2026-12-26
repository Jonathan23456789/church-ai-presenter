import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, MonitorPlay, Palette, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { EcosystemTemplatesBar } from './EcosystemTemplatesBar';
import { useToast } from './ui/ToastProvider';
import { CollapsiblePanel } from './ui/MotionPrimitives';
import { DEFAULT_PRESENTATION_THEME } from '../shared/presentationThemes';
import type {
  PresentationSlide,
  PresentationTemplateCategory,
  PresentationTemplateRecord,
  PresentationTheme,
  ProjectorFontFamily,
  ProjectorTextPosition,
  UILanguage,
} from '../shared/types';

interface TemplatesStudioViewProps {
  lang: UILanguage;
  liveTheme: PresentationTheme;
  onRefreshPresentation: () => void;
}

const TEMPLATE_CATEGORIES: Array<{ id: PresentationTemplateCategory | 'all'; labelAr: string; labelEn: string }> = [
  { id: 'all', labelAr: 'الكل', labelEn: 'All' },
  { id: 'bible', labelAr: 'آيات كتابية', labelEn: 'Scripture' },
  { id: 'hymn', labelAr: 'ترانيم', labelEn: 'Hymns' },
  { id: 'sermon', labelAr: 'عظة', labelEn: 'Sermon' },
  { id: 'announcement', labelAr: 'إعلانات', labelEn: 'Announcement' },
  { id: 'opening', labelAr: 'افتتاح', labelEn: 'Opening' },
  { id: 'transition', labelAr: 'فاصل فقرات', labelEn: 'Transition' },
  { id: 'prayer', labelAr: 'صلاة', labelEn: 'Prayer' },
  { id: 'occasion', labelAr: 'مناسبات', labelEn: 'Occasion' },
  { id: 'custom', labelAr: 'مخصص', labelEn: 'Custom' },
];

export const TemplatesStudioView: React.FC<TemplatesStudioViewProps> = ({
  lang,
  liveTheme,
  onRefreshPresentation,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const [templates, setTemplates] = useState<PresentationTemplateRecord[]>([]);
  const [catFilter, setCatFilter] = useState<PresentationTemplateCategory | 'all'>('all');
  const [selectedId, setSelectedId] = useState<number>(0);

  const [name, setName] = useState(isAr ? 'قالب كنسي مخصص' : 'Custom Church Template');
  const [category, setCategory] = useState<PresentationTemplateCategory>('custom');
  const [config, setConfig] = useState<Partial<PresentationTheme>>({ ...DEFAULT_PRESENTATION_THEME });
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    const res = await fetch('/api/templates');
    if (res.ok) {
      const list = (await res.json()) as PresentationTemplateRecord[];
      setTemplates(list);
      if (list.length > 0 && selectedId === 0) {
        setSelectedId(list[0].id);
        setName(list[0].name);
        setCategory(list[0].category);
        setConfig({ ...DEFAULT_PRESENTATION_THEME, ...list[0].config });
      }
    }
  }, [selectedId]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const filtered = useMemo(
    () => (catFilter === 'all' ? templates : templates.filter((t) => t.category === catFilter)),
    [templates, catFilter]
  );

  const selectedRecord = templates.find((t) => t.id === selectedId) || null;

  const previewTheme: PresentationTheme = useMemo(
    () => ({
      ...liveTheme,
      ...config,
    }),
    [liveTheme, config]
  );

  const sampleSlide: PresentationSlide = useMemo(
    () => ({
      id: 'tpl-sample',
      itemType: category === 'hymn' ? 'hymn' : 'bible',
      title: isAr ? 'مزمور ٢٣:١' : 'Psalm 23:1',
      subtitle: isAr ? 'الرب راعيّ فلا يعوزني شيء' : 'The Lord is my shepherd',
      body: isAr
        ? 'الرَّبُّ رَاعِيَّ فَلاَ يُعْوِزُنِي شَيْءٌ. فِي مَرَاعٍ خُضْرٍ يُرْبِضُنِي.'
        : 'The Lord is my shepherd; I shall not want. He makes me lie down in green pastures.',
      direction: isAr ? 'rtl' : 'ltr',
      reference: isAr ? 'مزمور ٢٣ : ١ - ٢' : 'Psalm 23:1-2',
    }),
    [category, isAr]
  );

  const handleSelect = (tpl: PresentationTemplateRecord) => {
    setSelectedId(tpl.id);
    setName(tpl.name);
    setCategory(tpl.category);
    setConfig({ ...DEFAULT_PRESENTATION_THEME, ...tpl.config });
    setStatusMsg(null);
  };

  const handleSaveAsNew = async () => {
    if (!name.trim()) return;
    const res = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), category, config }),
    });
    if (res.ok) {
      const created = (await res.json()) as PresentationTemplateRecord;
      setSelectedId(created.id);
      const msg = isAr ? 'تم حفظ القالب المخصص الجديد' : 'Custom template saved';
      setStatusMsg(msg);
      pushToast(msg, 'success');
      await loadTemplates();
    }
  };

  const handleUpdateExisting = async () => {
    if (!selectedRecord || selectedRecord.is_builtin) return;
    const res = await fetch(`/api/templates/${selectedRecord.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), category, config }),
    });
    if (res.ok) {
      const msg = isAr ? 'تم تحديث القالب' : 'Template updated';
      setStatusMsg(msg);
      pushToast(msg, 'success');
      await loadTemplates();
    }
  };

  const handleDeleteCustom = async (id: number) => {
    const res = await fetch(`/api/templates/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setSelectedId(0);
      const msg = isAr ? 'تم حذف القالب' : 'Template deleted';
      setStatusMsg(msg);
      pushToast(msg, 'info');
      await loadTemplates();
    }
  };

  const handleApplyLive = async () => {
    if (!selectedId) return;
    const res = await fetch(`/api/templates/${selectedId}/apply`, { method: 'POST' });
    if (res.ok) {
      onRefreshPresentation();
      const msg = isAr ? 'تم تطبيق القالب على العرض المباشر!' : 'Template applied to live output!';
      setStatusMsg(msg);
      pushToast(msg, 'success');
    }
  };

  return (
    <div className="space-y-5">
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Palette className="w-5 h-5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'استوديو قوالب العرض الكنسية' : 'Presentation Templates Studio'}</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'قوالب جاهزة ومخصصة للآيات والترانيم والعظات والإعلانات مع معاينة وتطبيق فوري'
              : 'Built-in and custom layouts for Scripture, Hymns, Sermons & Announcements with instant live apply.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="template-save-new-btn"
            onClick={handleSaveAsNew}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'حفظ كقالب جديد' : 'Save as New'}</span>
          </button>
          <button
            type="button"
            data-testid="template-apply-live-btn"
            onClick={handleApplyLive}
            disabled={!selectedId}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg text-xs disabled:opacity-50 cursor-pointer"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>{isAr ? 'تطبيق على العرض المباشر' : 'Apply to Live'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/35 text-xs font-medium text-[var(--semantic-success)] flex items-center gap-2">
          <Check className="w-4 h-4" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Category Pills */}
      <div className="flex flex-wrap gap-1.5">
        {TEMPLATE_CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCatFilter(c.id)}
            className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
              catFilter === c.id
                ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            {isAr ? c.labelAr : c.labelEn}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Templates Gallery */}
        <aside className="xl:col-span-4 studio-surface rounded-2xl p-4 space-y-2 max-h-[580px] overflow-y-auto">
          {filtered.map((tpl) => (
            <div
              key={tpl.id}
              onClick={() => handleSelect(tpl)}
              className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                selectedId === tpl.id
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-6 h-6 rounded-md border border-black/20 shrink-0"
                  style={{ backgroundColor: tpl.config.backgroundColor || '#12536C' }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">{tpl.name}</div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {tpl.category} · {tpl.is_builtin ? (isAr ? 'افتراضي' : 'Built-in') : isAr ? 'مخصص' : 'Custom'}
                  </div>
                </div>
              </div>
              {!tpl.is_builtin && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteCustom(tpl.id);
                  }}
                  className="p-1 rounded text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </aside>

        {/* Live Preview & Style Customizer */}
        <section className="xl:col-span-8 studio-surface rounded-2xl p-5 space-y-4">
          <div className="aspect-video w-full rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-monitor)]">
            <SlideCanvas
              slide={sampleSlide}
              theme={previewTheme}
              isPresenting
              isBlackScreen={false}
              isBlankScreen={false}
              compact
            />
          </div>

          <CollapsiblePanel
            testId="template-style-customize-panel"
            icon={SlidersHorizontal}
            title={isAr ? 'تخصيص الخط والموضع والألوان' : 'Customize Typography, Layout & Colors'}
            subtitle={`${name} · ${category} · ${config.fontSize || 48}px`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'اسم القالب' : 'Template Name'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'التصنيف' : 'Category'}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PresentationTemplateCategory)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  {TEMPLATE_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.labelAr : c.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'الخط' : 'Font Family'}
                </label>
                <select
                  value={config.fontFamily || 'amiri'}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, fontFamily: e.target.value as ProjectorFontFamily }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="amiri">Amiri (نسخ)</option>
                  <option value="cairo">Cairo (حديث)</option>
                  <option value="jakarta">Plus Jakarta Sans</option>
                  <option value="classic-serif">Classic Serif</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'حجم الخط' : 'Font Size'} ({config.fontSize || 48}px)
                </label>
                <input
                  type="range"
                  min={28}
                  max={76}
                  value={config.fontSize || 48}
                  onChange={(e) => setConfig((c) => ({ ...c, fontSize: Number(e.target.value) }))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'موضع النص' : 'Text Position'}
                </label>
                <select
                  value={config.textPosition || 'center'}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, textPosition: e.target.value as ProjectorTextPosition }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="top">{isAr ? 'أعلى' : 'Top'}</option>
                  <option value="center">{isAr ? 'وسط' : 'Center'}</option>
                  <option value="bottom">{isAr ? 'أسفل' : 'Bottom'}</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'محاذاة النص' : 'Alignment'}
                </label>
                <select
                  value={config.textAlign || 'center'}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, textAlign: e.target.value as 'center' | 'start' }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="center">{isAr ? 'توسيط' : 'Center'}</option>
                  <option value="start">{isAr ? 'بداية السطر' : 'Start'}</option>
                </select>
              </div>

              <div className="flex items-center gap-3">
                <div>
                  <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? 'الخلفية' : 'Bg'}
                  </label>
                  <input
                    type="color"
                    value={config.backgroundColor || '#12536C'}
                    onChange={(e) => setConfig((c) => ({ ...c, backgroundColor: e.target.value }))}
                    className="w-10 h-8 rounded border border-[var(--border-hairline)] bg-transparent cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? 'النص' : 'Text'}
                  </label>
                  <input
                    type="color"
                    value={config.textColor || '#F7F9FC'}
                    onChange={(e) => setConfig((c) => ({ ...c, textColor: e.target.value }))}
                    className="w-10 h-8 rounded border border-[var(--border-hairline)] bg-transparent cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[var(--text-secondary)] mb-1">
                    {isAr ? 'التمييز' : 'Accent'}
                  </label>
                  <input
                    type="color"
                    value={config.accentColor || '#65D5CB'}
                    onChange={(e) => setConfig((c) => ({ ...c, accentColor: e.target.value }))}
                    className="w-10 h-8 rounded border border-[var(--border-hairline)] bg-transparent cursor-pointer"
                  />
                </div>
              </div>

              <div className="sm:col-span-2 flex items-end justify-end gap-2">
                {selectedRecord && !selectedRecord.is_builtin && (
                  <button
                    type="button"
                    onClick={handleUpdateExisting}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[var(--semantic-success)] text-white font-semibold text-xs hover:opacity-90 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حفظ التعديلات على القالب' : 'Update Template'}</span>
                  </button>
                )}
              </div>
            </div>
          </CollapsiblePanel>
        </section>
      </div>
      <EcosystemTemplatesBar lang={lang} liveTheme={liveTheme} />
    </div>
  );
};
