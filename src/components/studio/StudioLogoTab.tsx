// © 2026 Jonathan. All Rights Reserved.
import React, { useState } from 'react';
import { BookmarkPlus, Check, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import type { BroadcastLogoConfig, BroadcastLogoPreset, LogoCorner } from '../../shared/studioTypes';
import type { MediaItem, UILanguage } from '../../shared/types';

interface StudioLogoTabProps {
  lang: UILanguage;
  logoConfig: BroadcastLogoConfig;
  logoPresets: BroadcastLogoPreset[];
  mediaImages: MediaItem[];
  canManageLogo: boolean;
  onUpdateLogo: (next: BroadcastLogoConfig) => void;
  onUploadLogoFile: (file: File) => Promise<void>;
  onSavePreset: (name: string, config: BroadcastLogoConfig) => Promise<void>;
  onDeletePreset: (id: number) => Promise<void>;
}

export const StudioLogoTab: React.FC<StudioLogoTabProps> = ({
  lang,
  logoConfig,
  logoPresets,
  mediaImages,
  canManageLogo,
  onUpdateLogo,
  onUploadLogoFile,
  onSavePreset,
  onDeletePreset,
}) => {
  const isAr = lang === 'ar';
  const [presetName, setPresetName] = useState('');
  const [uploading, setUploading] = useState(false);

  const patch = (updates: Partial<BroadcastLogoConfig>) => {
    onUpdateLogo({ ...logoConfig, ...updates });
  };

  const corners: Array<{ id: LogoCorner; en: string; ar: string }> = [
    { id: 'top-left', en: 'Top Left', ar: 'أعلى اليسار' },
    { id: 'top-right', en: 'Top Right', ar: 'أعلى اليمين' },
    { id: 'bottom-left', en: 'Bottom Left', ar: 'أسفل اليسار' },
    { id: 'bottom-right', en: 'Bottom Right', ar: 'أسفل اليمين' },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <section className="lg:col-span-7 studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'شعار الكنيسة المباشر (Watermark)' : 'Live Church Logo & Watermark'}
            </h3>
          </div>

          <button
            type="button"
            disabled={!canManageLogo}
            data-testid="studio-logo-toggle"
            onClick={() => patch({ enabled: !logoConfig.enabled })}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              logoConfig.enabled ? 'studio-btn-primary' : 'studio-btn-secondary'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {logoConfig.enabled
                ? isAr
                  ? 'الشعار ظاهر على البث'
                  : 'Logo Live on Air'
                : isAr
                ? 'إظهار الشعار على البث'
                : 'Enable Live Logo'}
            </span>
          </button>
        </div>

        {/* Upload or Select Image */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl studio-well p-3 space-y-2">
            <label className="block text-xs font-semibold text-[var(--text-primary)]">
              {isAr ? 'رفع ملف الشعار (PNG / SVG / WEBP)' : 'Upload Logo File (PNG / SVG / WEBP)'}
            </label>
            <label className="inline-flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-xl studio-btn-primary text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? (isAr ? 'جاري الرفع...' : 'Uploading...') : isAr ? 'اختيار صورة الشعار' : 'Upload Logo Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                disabled={!canManageLogo || uploading}
                onChange={async (e) => {
                  const input = e.target;
                  const f = input.files?.[0];
                  if (!f) return;
                  setUploading(true);
                  try {
                    await onUploadLogoFile(f);
                  } finally {
                    input.value = '';
                    setUploading(false);
                  }
                }}
              />
            </label>
          </div>

          <div className="rounded-xl studio-well p-3 space-y-2">
            <label htmlFor="studio-logo-library-select" className="block text-xs font-semibold text-[var(--text-primary)]">
              {isAr ? 'أو اختر من مكتبة الوسائط' : 'Or Pick from Media Library'}
            </label>
            <select
              id="studio-logo-library-select"
              disabled={!canManageLogo}
              value={logoConfig.imageUrl}
              onChange={(e) => patch({ imageUrl: e.target.value, enabled: Boolean(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="">{isAr ? '-- اختر صورة --' : '-- Choose Image --'}</option>
              {logoConfig.imageUrl && !mediaImages.some((m) => m.playable_url === logoConfig.imageUrl) && (
                <option value={logoConfig.imageUrl}>{logoConfig.label || 'Uploaded Logo'}</option>
              )}
              {mediaImages.map((img) => (
                <option key={img.id} value={img.playable_url}>
                  {img.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Corner Anchor Grid */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--text-secondary)]">
            {isAr ? 'موقع الشعار على الشاشة' : 'Screen Corner Position'}
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {corners.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={!canManageLogo}
                onClick={() => patch({ corner: c.id })}
                className={`px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  logoConfig.corner === c.id ? 'studio-btn-primary' : 'studio-btn-secondary'
                }`}
              >
                {isAr ? c.ar : c.en}
              </button>
            ))}
          </div>
        </div>

        {/* Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-medium text-[var(--text-secondary)]">{isAr ? 'حجم الشعار' : 'Logo Width'}</span>
              <span className="font-mono-tabular font-bold">{logoConfig.widthPct}%</span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              step={0.5}
              disabled={!canManageLogo}
              value={logoConfig.widthPct}
              onChange={(e) => patch({ widthPct: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-medium text-[var(--text-secondary)]">{isAr ? 'الشفافية' : 'Opacity'}</span>
              <span className="font-mono-tabular font-bold">{Math.round(logoConfig.opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.02}
              disabled={!canManageLogo}
              value={logoConfig.opacity}
              onChange={(e) => patch({ opacity: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-medium text-[var(--text-secondary)]">{isAr ? 'الإزاحة الأفقية X' : 'Horizontal Margin X'}</span>
              <span className="font-mono-tabular font-bold">{logoConfig.offsetXPct}%</span>
            </div>
            <input
              type="range"
              min={1}
              max={15}
              step={0.5}
              disabled={!canManageLogo}
              value={logoConfig.offsetXPct}
              onChange={(e) => patch({ offsetXPct: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-medium text-[var(--text-secondary)]">{isAr ? 'الإزاحة الرأسية Y' : 'Vertical Margin Y'}</span>
              <span className="font-mono-tabular font-bold">{logoConfig.offsetYPct}%</span>
            </div>
            <input
              type="range"
              min={1}
              max={15}
              step={0.5}
              disabled={!canManageLogo}
              value={logoConfig.offsetYPct}
              onChange={(e) => patch({ offsetYPct: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* Toggles */}
        <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-[var(--text-primary)]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManageLogo}
              checked={logoConfig.rounded}
              onChange={(e) => patch({ rounded: e.target.checked })}
              className="accent-[var(--accent-primary)]"
            />
            <span>{isAr ? 'حواف ناعمة' : 'Rounded Corners'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManageLogo}
              checked={logoConfig.dropShadow}
              onChange={(e) => patch({ dropShadow: e.target.checked })}
              className="accent-[var(--accent-primary)]"
            />
            <span>{isAr ? 'ظل احترافي' : 'Drop Shadow'}</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManageLogo}
              checked={logoConfig.respectSafeArea}
              onChange={(e) => patch({ respectSafeArea: e.target.checked })}
              className="accent-[var(--accent-primary)]"
            />
            <span>{isAr ? 'احترام المنطقة الآمنة للبث' : 'Broadcast Safe Area'}</span>
          </label>
        </div>
      </section>

      {/* Logo Preview & Saved Presets */}
      <section className="lg:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          {isAr ? 'قوالب الشعار المحفوظة' : 'Saved Logo Presets'}
        </h3>

        <div className="rounded-xl bg-[var(--bg-monitor)] border border-[var(--border-strong)] p-4 aspect-video relative overflow-hidden flex items-center justify-center">
          <span className="text-[11px] text-white/40">
            {logoConfig.imageUrl
              ? isAr
                ? 'معاينة موضع الشعار'
                : 'Watermark Placement Preview'
              : isAr
              ? 'ارفع شعار الكنيسة للمعاينة'
              : 'Upload a church logo to preview'}
          </span>
          {logoConfig.imageUrl && (
            <img
              src={logoConfig.imageUrl}
              alt={logoConfig.label || 'Church Logo'}
              style={{
                width: `${Math.max(10, Math.min(35, logoConfig.widthPct * 1.4))}%`,
                opacity: logoConfig.opacity,
                borderRadius: logoConfig.rounded ? '12%' : '0',
                filter: logoConfig.dropShadow ? 'drop-shadow(0 4px 10px rgba(0,0,0,0.65))' : 'none',
                top: logoConfig.corner.startsWith('top') ? `${logoConfig.offsetYPct}%` : undefined,
                bottom: logoConfig.corner.startsWith('bottom') ? `${logoConfig.offsetYPct}%` : undefined,
                left: logoConfig.corner.endsWith('left') ? `${logoConfig.offsetXPct}%` : undefined,
                right: logoConfig.corner.endsWith('right') ? `${logoConfig.offsetXPct}%` : undefined,
              }}
              className="absolute object-contain pointer-events-none"
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={isAr ? 'اسم القالب (مثال: شعار خدمة الأحد)' : 'Preset name (e.g. Sunday Top-Right)'}
            className="flex-1 px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={!canManageLogo || !presetName.trim()}
            onClick={async () => {
              await onSavePreset(presetName.trim(), logoConfig);
              setPresetName('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl studio-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>{isAr ? 'حفظ' : 'Save'}</span>
          </button>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto">
          {logoPresets.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {isAr ? 'لا توجد قوالب شعار محفوظة بعد.' : 'No saved logo presets yet.'}
            </p>
          ) : (
            logoPresets.map((preset) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl studio-well"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {preset.image_url && (
                    <img
                      src={preset.image_url}
                      alt={preset.name}
                      className="w-8 h-8 rounded object-contain bg-[var(--bg-monitor)] shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {preset.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {preset.config.corner} · {preset.config.widthPct}%
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!canManageLogo}
                    onClick={() => onUpdateLogo({ ...preset.config, enabled: true })}
                    className="px-2.5 py-1 rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer"
                  >
                    {isAr ? 'تطبيق' : 'Apply'}
                  </button>
                  <button
                    type="button"
                    disabled={!canManageLogo}
                    onClick={() => onDeletePreset(preset.id)}
                    aria-label={`Delete preset ${preset.name}`}
                    className="p-1.5 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
