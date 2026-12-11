import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Palette, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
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
      setStatusMsg(isAr ? 'تم حفظ القالب المخصص الجديد' : 'Custom template saved');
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
      setStatusMsg(isAr ? 'تم تحديث القالب' : 'Template updated');
      await loadTemplates();
    }
  };

  const handleDeleteCustom = async (id: number) => {
    const res = await fetch(`/api/templates/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setSelectedId(0);
      setStatusMsg(isAr ? 'تم حذف القالب' : 'Template deleted');
      await loadTemplates();
    }
  };

  const handleApplyLive = async () => {
    if (!selectedId) return;
    const res = await fetch(`/api/templates/${selectedId}/apply`, { method: 'POST' });
    if (res.ok) {
      onRefreshPresentation();
      setStatusMsg(isAr ? 'تم تطبيق القالب على العرض المباشر!' : 'Template applied to live output!');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#F8F7F2] flex items-center gap-2">
            <Palette className="w-5 h-5 text-[#D6B56D]" />
            <span>{isAr ? 'استوديو قوالب العرض الكنسية' : 'Presentation Templates Studio'}</span>
          </h2>
          <p className="text-xs text-[#AAB4C9] mt-0.5">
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs font-medium text-[#F8F7F2] hover:border-[#D6B56D]"
          >
            <Plus className="w-3.5 h-3.5 text-[#D6B56D]" />
            <span>{isAr ? 'حفظ كقالب جديد' : 'Save as New'}</span>
          </button>
          <button
            type="button"
            data-testid="template-apply-live-btn"
            onClick={handleApplyLive}
            disabled={!selectedId}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isAr ? 'تطبيق على العرض المباشر' : 'Apply to Live'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-[#38B982]/15 border border-[#38B982]/40 text-xs text-[#38B982] flex items-center gap-2">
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
            className={`px-3 py-1.5 rounded-lg text-xs border ${
              catFilter === c.id
                ? 'bg-[#D6B56D] border-[#D6B56D] text-slate-950 font-semibold'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)] text-[#AAB4C9] hover:text-[#F8F7F2]'
            }`}
          >
            {isAr ? c.labelAr : c.labelEn}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Templates Gallery */}
        <aside className="xl:col-span-4 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-4 space-y-2 max-h-[580px] overflow-y-auto">
          {filtered.map((tpl) => (
            <div
              key={tpl.id}
              onClick={() => handleSelect(tpl)}
              className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                selectedId === tpl.id
                  ? 'bg-[#1C2B50] border-[#D6B56D]'
                  : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-6 h-6 rounded-md border border-white/20 shrink-0"
                  style={{ backgroundColor: tpl.config.backgroundColor || '#101A38' }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#F8F7F2] truncate">{tpl.name}</div>
                  <div className="text-[10px] text-[#8994AA]">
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
                  className="p-1 rounded text-[#E36B70] hover:bg-[#141F3D]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </aside>

        {/* Live Preview & Style Customizer */}
        <section className="xl:col-span-8 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 space-y-4">
          <div className="aspect-video w-full rounded-xl overflow-hidden border border-[rgba(214,181,109,0.18)]">
            <SlideCanvas
              slide={sampleSlide}
              theme={previewTheme}
              isPresenting
              isBlackScreen={false}
              isBlankScreen={false}
              compact
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'اسم القالب' : 'Template Name'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'التصنيف' : 'Category'}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PresentationTemplateCategory)}
                className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              >
                {TEMPLATE_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id}>
                    {isAr ? c.labelAr : c.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'الخط' : 'Font Family'}
              </label>
              <select
                value={config.fontFamily || 'amiri'}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, fontFamily: e.target.value as ProjectorFontFamily }))
                }
                className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              >
                <option value="amiri">Amiri (نسخ)</option>
                <option value="cairo">Cairo (حديث)</option>
                <option value="jakarta">Plus Jakarta Sans</option>
                <option value="classic-serif">Classic Serif</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'حجم الخط' : 'Font Size'} ({config.fontSize || 48}px)
              </label>
              <input
                type="range"
                min={28}
                max={76}
                value={config.fontSize || 48}
                onChange={(e) => setConfig((c) => ({ ...c, fontSize: Number(e.target.value) }))}
                className="w-full accent-[#D6B56D]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'موضع النص' : 'Text Position'}
              </label>
              <select
                value={config.textPosition || 'center'}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, textPosition: e.target.value as ProjectorTextPosition }))
                }
                className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              >
                <option value="top">{isAr ? 'أعلى' : 'Top'}</option>
                <option value="center">{isAr ? 'وسط' : 'Center'}</option>
                <option value="bottom">{isAr ? 'أسفل' : 'Bottom'}</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#AAB4C9] mb-1">
                {isAr ? 'محاذاة النص' : 'Alignment'}
              </label>
              <select
                value={config.textAlign || 'center'}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, textAlign: e.target.value as 'center' | 'start' }))
                }
                className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
              >
                <option value="center">{isAr ? 'توسيط' : 'Center'}</option>
                <option value="start">{isAr ? 'بداية السطر' : 'Start'}</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <div>
                <label className="block text-[10px] text-[#AAB4C9] mb-1">
                  {isAr ? 'الخلفية' : 'Bg'}
                </label>
                <input
                  type="color"
                  value={config.backgroundColor || '#101A38'}
                  onChange={(e) => setConfig((c) => ({ ...c, backgroundColor: e.target.value }))}
                  className="w-10 h-8 rounded bg-transparent cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#AAB4C9] mb-1">
                  {isAr ? 'النص' : 'Text'}
                </label>
                <input
                  type="color"
                  value={config.textColor || '#F8F7F2'}
                  onChange={(e) => setConfig((c) => ({ ...c, textColor: e.target.value }))}
                  className="w-10 h-8 rounded bg-transparent cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#AAB4C9] mb-1">
                  {isAr ? 'التمييز' : 'Accent'}
                </label>
                <input
                  type="color"
                  value={config.accentColor || '#D6B56D'}
                  onChange={(e) => setConfig((c) => ({ ...c, accentColor: e.target.value }))}
                  className="w-10 h-8 rounded bg-transparent cursor-pointer"
                />
              </div>
            </div>

            <div className="sm:col-span-2 flex items-end justify-end gap-2">
              {selectedRecord && !selectedRecord.is_builtin && (
                <button
                  type="button"
                  onClick={handleUpdateExisting}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#38B982] text-slate-950 font-semibold text-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isAr ? 'حفظ التعديلات على القالب' : 'Update Template'}</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
