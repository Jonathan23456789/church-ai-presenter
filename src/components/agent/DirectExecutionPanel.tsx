// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  AGENT_PERMISSION_DEFINITIONS,
  type AgentPermissionCategory,
  type AgentPermissionConfig,
  type PermissionMode,
} from '../../shared/agentTypes';
import type { UILanguage } from '../../shared/types';

interface DirectExecutionPanelProps {
  lang: UILanguage;
  permissions: AgentPermissionConfig;
  saving: boolean;
  onUpdate: (patch: {
    directExecution?: boolean;
    modes?: Partial<Record<AgentPermissionCategory, PermissionMode>>;
    preset?: 'safe' | 'assistive' | 'live_assisted';
  }) => void;
}

type PermGroup = 'search' | 'presentation' | 'media' | 'planning' | 'system';

const GROUP_LABELS: Record<PermGroup, { ar: string; en: string }> = {
  search: { ar: 'البحث والقراءة والمستندات', en: 'Search, Reading & Files' },
  presentation: { ar: 'التحكم في البروجكتور والعرض المباشر', en: 'Audience Screen & Slides' },
  media: { ar: 'الوسائط والملفات', en: 'Media & Files' },
  planning: { ar: 'برنامج الاجتماع وخطط الخدمة', en: 'Service Plans & Playlists' },
  system: { ar: 'إعدادات النظام', en: 'System Settings' },
};

export const DirectExecutionPanel: React.FC<DirectExecutionPanelProps> = ({
  lang,
  permissions,
  saving,
  onUpdate,
}) => {
  const isAr = lang === 'ar';
  const groups: PermGroup[] = ['search', 'presentation', 'media', 'planning', 'system'];

  return (
    <div className="space-y-5" data-testid="agent-v2-permissions-panel">
      {/* Master Switch + Quick Policy Presets */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D6B56D]" />
            <h3 className="text-base font-bold text-[#F8F7F2]">
              {isAr ? 'التحكم في التنفيذ المباشر (19 صلاحية)' : 'Direct Execution Control (19 Permissions)'}
            </h3>
          </div>
          <p className="text-xs text-[#AAB4C9]">
            {isAr
              ? 'يتحكم المشغل يدوياً بالكامل في ما يُنفذ تلقائياً أو يتطلب موافقة أو يُمنع نهائياً. لا يمكن للذكاء الاصطناعي تعديل هذه الصلاحيات أبداً.'
              : 'Operator controls which capabilities run automatically, require manual confirmation, or remain disabled. AI cannot alter these permissions.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="toggle-master-direct-execution"
            disabled={saving}
            onClick={() => onUpdate({ directExecution: !permissions.directExecution })}
            className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg border text-xs font-bold transition-colors ${
              permissions.directExecution
                ? 'bg-[#38B982]/20 border-[#38B982] text-[#38B982]'
                : 'bg-[#101A38] border-[rgba(214,181,109,0.28)] text-[#AAB4C9] hover:text-[#F8F7F2]'
            }`}
          >
            <span className="font-mono-tabular">
              {isAr
                ? `التنفيذ المباشر: ${permissions.directExecution ? 'مُفعّل ON' : 'مُعطل OFF'}`
                : `DIRECT EXECUTION: ${permissions.directExecution ? 'ON' : 'OFF'}`}
            </span>
          </button>
        </div>
      </div>

      {/* Presets Strip */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-[#AAB4C9]">
          {isAr ? 'أوضاع سياسة سريعة:' : 'Policy Presets:'}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="preset-safe"
            disabled={saving}
            onClick={() => onUpdate({ preset: 'safe' })}
            className="px-3 py-1.5 rounded-lg bg-[#1C2B50] hover:bg-[#243663] border border-[rgba(214,181,109,0.18)] text-xs font-medium text-[#F8F7F2]"
          >
            {isAr ? 'آمن — بحث تلقائي وعرض بموافقة' : 'Safe Read-Only'}
          </button>
          <button
            type="button"
            data-testid="preset-assistive"
            disabled={saving}
            onClick={() => onUpdate({ preset: 'assistive' })}
            className="px-3 py-1.5 rounded-lg bg-[#1C2B50] hover:bg-[#243663] border border-[rgba(214,181,109,0.18)] text-xs font-medium text-[#F8F7F2]"
          >
            {isAr ? 'مساعد تحضير (تجهيز تلقائي + بث يدوي)' : 'Assistive Prep'}
          </button>
          <button
            type="button"
            data-testid="preset-live"
            disabled={saving}
            onClick={() => onUpdate({ preset: 'live_assisted' })}
            className="px-3 py-1.5 rounded-lg bg-[#D6B56D]/15 hover:bg-[#D6B56D]/25 border border-[#D6B56D]/40 text-xs font-semibold text-[#D6B56D]"
          >
            {isAr ? 'بث مباشر مساعد (تشغيل كامل ما عدا الحذف)' : 'Live Assisted'}
          </button>
        </div>
      </div>

      {/* Grouped Categories */}
      {groups.map((grp) => {
        const defs = AGENT_PERMISSION_DEFINITIONS.filter((d) => d.group === grp);
        return (
          <div key={grp} className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
              {isAr ? GROUP_LABELS[grp].ar : GROUP_LABELS[grp].en}
            </h4>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {defs.map((def) => {
                const mode = permissions.modes[def.key] || def.defaultMode;
                const lastExec = permissions.lastExecuted?.[def.key];

                return (
                  <div
                    key={def.key}
                    data-testid={`perm-row-${def.key}`}
                    className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8F7F2]">
                          {def.alwaysRequiresConfirmation && <ShieldAlert className="w-3.5 h-3.5 text-[#E36B70] shrink-0" />}
                          <span>{isAr ? def.titleAr : def.titleEn}</span>
                        </div>
                        <div className="text-[11px] text-[#8994AA] mt-0.5">
                          {isAr ? def.descriptionAr : def.descriptionEn}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-[#8994AA] shrink-0">{def.key}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[rgba(214,181,109,0.12)]">
                      <div className="inline-flex rounded-md bg-[#141F3D] p-0.5 border border-[rgba(214,181,109,0.16)]">
                        {(['automatic', 'approval_required', 'disabled'] as PermissionMode[]).map((m) => {
                          const lockedAuto = def.alwaysRequiresConfirmation && m === 'automatic';
                          const active = mode === m;
                          const label =
                            m === 'automatic'
                              ? isAr
                                ? 'تلقائي'
                                : 'Automatic'
                              : m === 'approval_required'
                              ? isAr
                                ? 'بموافقة'
                                : 'Approval'
                              : isAr
                              ? 'معطل'
                              : 'Disabled';
                          return (
                            <button
                              key={m}
                              type="button"
                              disabled={saving || lockedAuto}
                              data-testid={`perm-${def.key}-${m}`}
                              title={lockedAuto ? (isAr ? 'الحذف يتطلب تأكيداً دائماً' : 'Deletion always requires confirmation') : label}
                              onClick={() => onUpdate({ modes: { [def.key]: m } })}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                                active
                                  ? m === 'disabled'
                                    ? 'bg-[#E36B70] text-slate-950 font-semibold'
                                    : m === 'automatic'
                                    ? 'bg-[#38B982] text-slate-950 font-semibold'
                                    : 'bg-[#D6B56D] text-slate-950 font-semibold'
                                  : lockedAuto
                                  ? 'text-[#8994AA]/40 cursor-not-allowed'
                                  : 'text-[#AAB4C9] hover:text-[#F8F7F2]'
                              }`}
                            >
                              {lockedAuto && <Lock className="w-2.5 h-2.5 inline me-1" />}
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      {lastExec && (
                        <span className="text-[10px] font-mono-tabular text-[#8994AA]">
                          {lastExec.success ? 'OK' : 'ERR'} · {new Date(lastExec.at).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
