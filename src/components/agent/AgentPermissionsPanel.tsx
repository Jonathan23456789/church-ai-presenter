import React from 'react';
import { Lock, Shield, ShieldAlert, Zap } from 'lucide-react';
import {
  AGENT_PERMISSION_DEFINITIONS,
  type AgentPermissionCategory,
  type AgentPermissionConfig,
  type PermissionMode,
} from '../../shared/agentTypes';
import type { UILanguage } from '../../shared/types';

interface AgentPermissionsPanelProps {
  lang: UILanguage;
  permissions: AgentPermissionConfig | null;
  saving: boolean;
  onUpdatePermissions: (patch: {
    directExecution?: boolean;
    modes?: Partial<Record<AgentPermissionCategory, PermissionMode>>;
    preset?: 'safe_readonly' | 'assistive' | 'live_assisted';
  }) => Promise<void>;
}

const GROUP_LABELS: Record<string, { ar: string; en: string }> = {
  search: { ar: 'البحث والقراءة', en: 'Search & Reading' },
  presentation: { ar: 'العرض والشرائح', en: 'Screen & Slides' },
  media: { ar: 'الوسائط والملفات', en: 'Media & Files' },
  planning: { ar: 'تحضير الاجتماع والعروض', en: 'Service & Deck Prep' },
  system: { ar: 'إعدادات البرنامج', en: 'App Settings' },
};

export const AgentPermissionsPanel: React.FC<AgentPermissionsPanelProps> = ({
  lang,
  permissions,
  saving,
  onUpdatePermissions,
}) => {
  const isAr = lang === 'ar';

  if (!permissions) {
    return (
      <div className="p-4 text-xs text-[var(--text-muted)]">
        {isAr ? 'جاري تحميل إعدادات الأمان...' : 'Loading safety settings...'}
      </div>
    );
  }

  const groups = ['search', 'presentation', 'media', 'planning', 'system'] as const;

  return (
    <div className="space-y-4">
      {/* Master Direct Execution Toggle + Presets */}
      <div className="p-4 studio-well rounded-2xl space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Zap className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'التنفيذ التلقائي بدون سؤال' : 'Run Allowed Actions Directly'}</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'عند إيقافه، هيسألك المساعد قبل تغيير أي حاجة على شاشة العرض أو حفظ ملف جديد.'
                : 'When off, Churchly asks for your approval before changing the screen or saving anything.'}
            </p>
          </div>
          <label className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] shrink-0 cursor-pointer">
            <input
              type="checkbox"
              data-testid="agent-direct-exec-toggle"
              checked={permissions.directExecution}
              disabled={saving}
              onChange={(e) => onUpdatePermissions({ directExecution: e.target.checked })}
              className="w-5 h-5 accent-[var(--accent-primary)] rounded cursor-pointer"
            />
          </label>
        </div>

        <div className="space-y-2 pt-2.5 border-t border-[var(--border-hairline)]">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            {isAr ? 'اختر أسلوب العمل المناسب:' : 'Choose a quick safety profile:'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={saving}
              data-testid="agent-preset-safe"
              onClick={() => onUpdatePermissions({ preset: 'safe_readonly' })}
              className="studio-btn-secondary px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
            >
              {isAr ? 'آمن (يسأل دائماً)' : 'Safe (Ask Always)'}
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid="agent-preset-assistive"
              onClick={() => onUpdatePermissions({ preset: 'assistive' })}
              className="studio-btn-secondary px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
            >
              {isAr ? 'مساعد تحضيري' : 'Prep Assistant'}
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid="agent-preset-live"
              onClick={() => onUpdatePermissions({ preset: 'live_assisted' })}
              className="studio-btn-secondary px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
            >
              {isAr ? 'مباشر أثناء الخدمة' : 'Live Service'}
            </button>
          </div>
        </div>
      </div>

      {/* 19 Granular Categories by Group */}
      <div className="space-y-3.5">
        {groups.map((grp) => {
          const items = AGENT_PERMISSION_DEFINITIONS.filter((d) => d.group === grp);
          return (
            <div key={grp} className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)] px-1">
                {isAr ? GROUP_LABELS[grp].ar : GROUP_LABELS[grp].en} ({items.length})
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-2xl bg-[var(--bg-surface-subtle)]">
                {items.map((def) => {
                  const mode = permissions.modes[def.key] || def.defaultMode;
                  const lastExec = permissions.lastExecuted?.[def.key];
                  return (
                    <div key={def.key} className="p-3 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                          {def.alwaysRequiresConfirmation ? (
                            <Lock className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />
                          ) : def.riskLevel === 'high' ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" />
                          ) : (
                            <Shield className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                          )}
                          <span className="truncate">{isAr ? def.titleAr : def.titleEn}</span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                          {isAr ? def.descriptionAr : def.descriptionEn}
                        </p>
                        {lastExec && (
                          <p className="text-[11px] font-mono-tabular text-[var(--accent-ink)] truncate">
                            {new Date(lastExec.at).toLocaleTimeString()} · {lastExec.summary}
                          </p>
                        )}
                      </div>

                      <select
                        value={mode}
                        disabled={saving}
                        aria-label={isAr ? def.titleAr : def.titleEn}
                        data-testid={`perm-select-${def.key}`}
                        onChange={(e) =>
                          onUpdatePermissions({
                            modes: { [def.key]: e.target.value as PermissionMode },
                          })
                        }
                        className="min-h-[38px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] rounded-xl px-2.5 py-1.5 text-xs text-[var(--text-primary)] shrink-0 cursor-pointer"
                      >
                        {!def.alwaysRequiresConfirmation && (
                          <option value="automatic">{isAr ? 'تلقائي' : 'Automatic'}</option>
                        )}
                        <option value="approval_required">{isAr ? 'يسألني أولاً' : 'Ask First'}</option>
                        <option value="disabled">{isAr ? 'مغلق' : 'Off'}</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

