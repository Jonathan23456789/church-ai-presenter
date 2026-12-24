// © 2026 Jonathan. All Rights Reserved.
import React, { useEffect, useState } from 'react';
import { BarChart3, Database, HardDrive, Info, Monitor, Settings, Smartphone } from 'lucide-react';
import { SettingsView } from '../SettingsView';
import { MultiDisplayPanel } from '../MultiDisplayPanel';
import { MobileRemoteSetupView } from '../MobileRemoteSetupView';
import { DatabaseView } from '../DatabaseView';
import { ReportsAnalyticsView } from '../ReportsAnalyticsView';
import { AboutView } from '../AboutView';
import { StudioSystemReliabilityPanel } from '../studio/StudioSystemReliabilityPanel';
import { AnimatedTabBar, SectionTransition } from '../ui/MotionPrimitives';
import { formatBytes } from '../../shared/mediaUtils';
import type { DetectedDisplayInfo } from '../../hooks/usePresentationSync';
import type {
  AIMode,
  AgentRoleKey,
  BibleTranslationCode,
  DisplayConfig,
  MediaStorageStats,
  PresentationState,
  UILanguage,
} from '../../shared/types';

export type SettingsSubTab = 'general' | 'displays' | 'remote' | 'reports' | 'database' | 'about';

interface SettingsManagementSectionProps {
  lang: UILanguage;
  state: PresentationState;
  subTab?: SettingsSubTab;
  onChangeSubTab?: (tab: SettingsSubTab) => void;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiModel?: string;
  userRole?: AgentRoleKey;
  allowOnlineHymnDiscovery?: boolean;
  autoOnlineHymnFallback?: boolean;
  storeTranscripts: boolean;
  onChangeLang: (lang: UILanguage) => void;
  onChangeTranslation: (tr: BibleTranslationCode) => void;
  onChangeAIMode: (mode: AIMode) => void;
  onChangeAIModel?: (model: string) => void;
  onChangeUserRole?: (role: AgentRoleKey) => void;
  onToggleOnlineHymnDiscovery?: (val: boolean) => void;
  onToggleAutoOnlineHymnFallback?: (val: boolean) => void;
  onToggleAutoDisplay: (val: boolean) => void;
  onToggleStoreTranscripts: (val: boolean) => void;
  onOpenProjector: (channel?: 'primary' | 'secondary', display?: DetectedDisplayInfo | null) => void;
  onFullscreenProjector: (channel?: 'primary' | 'secondary') => void;
  onCloseProjector: (channel?: 'primary' | 'secondary' | 'all') => void;
  onUpdateDisplayConfig: (patch: Partial<DisplayConfig>) => void;
  onSendPreviewToSecondary: () => void;
  onControlSecondary: (updates: { isPresenting?: boolean; isBlackScreen?: boolean; delta?: number }) => void;
  onClearSecondary: () => void;
}

export const SettingsManagementSection: React.FC<SettingsManagementSectionProps> = ({
  lang,
  state,
  subTab: externalSubTab,
  onChangeSubTab,
  defaultTranslation,
  aiMode,
  aiModel,
  userRole,
  allowOnlineHymnDiscovery,
  autoOnlineHymnFallback,
  storeTranscripts,
  onChangeLang,
  onChangeTranslation,
  onChangeAIMode,
  onChangeAIModel,
  onChangeUserRole,
  onToggleOnlineHymnDiscovery,
  onToggleAutoOnlineHymnFallback,
  onToggleAutoDisplay,
  onToggleStoreTranscripts,
  onOpenProjector,
  onFullscreenProjector,
  onCloseProjector,
  onUpdateDisplayConfig,
  onSendPreviewToSecondary,
  onControlSecondary,
  onClearSecondary,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<SettingsSubTab>('general');
  const subTab = externalSubTab ?? internalSubTab;
  const setSubTab = (next: SettingsSubTab) => {
    setInternalSubTab(next);
    onChangeSubTab?.(next);
  };
  const [mediaStats, setMediaStats] = useState<MediaStorageStats | null>(null);

  useEffect(() => {
    if (subTab !== 'database') return;
    fetch('/api/media/stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMediaStats(d))
      .catch(() => {});
  }, [subTab]);

  const tabs: Array<{ id: SettingsSubTab; label: string; icon: typeof Settings; testId: string }> = [
    {
      id: 'general',
      label: lang === 'ar' ? 'الإعدادات العامة والذكاء' : 'General, Language & AI',
      icon: Settings,
      testId: 'settings-subtab-general',
    },
    {
      id: 'displays',
      label: lang === 'ar' ? 'إعدادات الشاشات المتعددة' : 'Multi-Display Config',
      icon: Monitor,
      testId: 'settings-subtab-displays',
    },
    {
      id: 'remote',
      label: lang === 'ar' ? 'ربط الموبايل عن بُعد' : 'Mobile Remote Setup',
      icon: Smartphone,
      testId: 'settings-subtab-remote',
    },
    {
      id: 'reports',
      label: lang === 'ar' ? 'التقارير والإحصائيات' : 'Reports & Analytics',
      icon: BarChart3,
      testId: 'settings-subtab-reports',
    },
    {
      id: 'database',
      label: lang === 'ar' ? 'النسخ الاحتياطي وقاعدة البيانات' : 'Backup, Database & Storage',
      icon: Database,
      testId: 'settings-subtab-database',
    },
    {
      id: 'about',
      label: lang === 'ar' ? 'حول التطبيق وحقوق النشر' : 'About & Copyright',
      icon: Info,
      testId: 'settings-subtab-about',
    },
  ];

  return (
    <div className="space-y-5">
      <AnimatedTabBar
        layoutId="churchly-settings-tabs"
        tabs={tabs}
        activeId={subTab}
        onChange={setSubTab}
      />

      <SectionTransition transitionKey={subTab}>
        {subTab === 'general' && (
          <SettingsView
            lang={lang}
            defaultTranslation={defaultTranslation}
            aiMode={aiMode}
            aiModel={aiModel}
            userRole={userRole}
            allowOnlineHymnDiscovery={allowOnlineHymnDiscovery}
            autoOnlineHymnFallback={autoOnlineHymnFallback}
            autoDisplayAI={state.autoDisplayAI}
            storeTranscripts={storeTranscripts}
            onChangeLang={onChangeLang}
            onChangeTranslation={onChangeTranslation}
            onChangeAIMode={onChangeAIMode}
            onChangeAIModel={onChangeAIModel}
            onChangeUserRole={onChangeUserRole}
            onToggleOnlineHymnDiscovery={onToggleOnlineHymnDiscovery}
            onToggleAutoOnlineHymnFallback={onToggleAutoOnlineHymnFallback}
            onToggleAutoDisplay={onToggleAutoDisplay}
            onToggleStoreTranscripts={onToggleStoreTranscripts}
          />
        )}

        {subTab === 'displays' && (
          <MultiDisplayPanel
            lang={lang}
            state={state}
            onOpenProjector={onOpenProjector}
            onFullscreenProjector={onFullscreenProjector}
            onCloseProjector={onCloseProjector}
            onUpdateDisplayConfig={onUpdateDisplayConfig}
            onSendPreviewToSecondary={onSendPreviewToSecondary}
            onControlSecondary={onControlSecondary}
            onClearSecondary={onClearSecondary}
          />
        )}

        {subTab === 'remote' && <MobileRemoteSetupView lang={lang} state={state} />}

        {subTab === 'reports' && <ReportsAnalyticsView lang={lang} />}

        {subTab === 'database' && (
          <div className="space-y-5">
            {mediaStats && (
              <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 max-w-3xl">
                <div className="flex items-center gap-3">
                  <HardDrive className="w-5 h-5 text-[var(--accent-ink)]" />
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {lang === 'ar' ? 'إحصائيات تخزين مركز الوسائط' : 'Media Center Storage Stats'}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                      {mediaStats.totalFiles} {lang === 'ar' ? 'ملف' : 'files'} ·{' '}
                      {formatBytes(mediaStats.totalBytes)} {lang === 'ar' ? 'مستخدمة' : 'used'}
                      {mediaStats.diskFreeBytes ? ` · ${formatBytes(mediaStats.diskFreeBytes)} free` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)] font-mono-tabular">
                  <span>PPTX: {mediaStats.byType.presentation?.count || 0}</span>
                  <span>PDF: {mediaStats.byType.pdf?.count || 0}</span>
                  <span>IMG: {mediaStats.byType.image?.count || 0}</span>
                  <span>VID: {mediaStats.byType.video?.count || 0}</span>
                  <span>AUD: {mediaStats.byType.audio?.count || 0}</span>
                </div>
              </div>
            )}
            <StudioSystemReliabilityPanel lang={lang} />
            <DatabaseView lang={lang} />
          </div>
        )}

        {subTab === 'about' && <AboutView lang={lang} />}
      </SectionTransition>
    </div>
  );
};
