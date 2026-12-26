// © 2026 Jonathan. All Rights Reserved.
// Unified CONNECT & STAGE Workspace (Phase 2).
// Houses two distinct publishing workspaces with separate server-enforced permissions:
//   A. Churchly Connect — audience-facing public surface (/connect)
//   B. Stage — private team-facing surface (/stage & /stage?mode=musician)
// Plus the dedicated QR Management Center with EXACTLY 3 scoped access types
// and non-destructive Projector QR Display controls.

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Lock,
  MessageSquare,
  Monitor,
  MonitorOff,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConnectPublishPanel } from '../ConnectPublishPanel';
import { studioFetch } from '../../utils/studioApi';
import { AnimatedTabBar, AnimatedModal, SectionTransition } from '../ui/MotionPrimitives';
import type {
  DeliveryStatus,
  LiveServiceNote,
  NoteVisibility,
  PresentationState,
  ProjectorQrOverlay,
  QrAccessType,
  UILanguage,
} from '../../shared/types';

export type ConnectStageSubTab = 'connect' | 'stage' | 'qr';

interface QrAccessItem {
  accessType: QrAccessType;
  labelEn: string;
  labelAr: string;
  audienceEn: string;
  audienceAr: string;
  roleScope: 'audience' | 'worship_leader' | 'speaker';
  visibilityScope: 'public_connect' | 'private_stage';
  tokenId: string;
  tokenPrefix: string;
  roomSlug: string;
  url: string;
  qrDataUrl: string;
  expiresAt: string;
  lastUsedAt: string | null;
  useCount: number;
  connectedClients: number;
  status: 'active';
}

interface StagePub {
  id: number;
  entity_type: string;
  title: string;
  summary: string;
  body: string;
  speaker_name: string;
  target_role: 'all_stage' | 'worship_leader' | 'speaker';
  visibility: 'private_stage';
  status: 'draft' | 'published' | 'unpublished';
  delivery_status: DeliveryStatus;
  published_at: string | null;
  updated_at: string;
}

interface InteractionItem {
  id: number;
  author_label: string;
  question_text: string;
  status: 'pending' | 'approved' | 'answered' | 'dismissed';
  response_text: string;
  delivery_status: DeliveryStatus;
  responded_at: string | null;
  created_at: string;
}

interface HandoffMsg {
  id: string;
  from_speaker: string;
  to_speaker: string;
  segment_title: string;
  message: string;
  service_context: string;
  delivery_status: DeliveryStatus;
  acknowledged_at: string | null;
  created_at: string;
}

interface AuditEntry {
  id: number;
  actor_role: string;
  action: string;
  target_type: string;
  destination: string;
  status: string;
  created_at: string;
}

interface StageAnnouncement {
  id: number;
  message: string;
  priority: string;
  active: number;
  created_at: string;
}

const DELIVERY_META: Record<DeliveryStatus, { en: string; ar: string; cls: string }> = {
  draft: { en: 'Draft', ar: 'مسودة', cls: 'text-[var(--text-muted)]' },
  pending: { en: 'Pending', ar: 'قيد الإرسال', cls: 'text-[var(--accent-brass)]' },
  published: { en: 'Published', ar: 'منشور', cls: 'text-[var(--semantic-live)]' },
  received: { en: 'Received', ar: 'تم الاستلام', cls: 'text-[var(--accent-ink)]' },
  failed: { en: 'Failed', ar: 'فشل', cls: 'text-[var(--semantic-danger)]' },
};

const VISIBILITY_OPTIONS: Array<{ value: NoteVisibility; en: string; ar: string; isPublic?: boolean }> = [
  { value: 'private_service', en: 'Private Service (Studio Only)', ar: 'خاصة بالخدمة (الاستوديو فقط)' },
  { value: 'worship_leader', en: 'Worship Leader (Private Stage)', ar: 'قائد الترنيم (منصة خاصة)' },
  { value: 'speaker', en: 'Speaker (Private Stage)', ar: 'المتكلم (منصة خاصة)' },
  { value: 'stage_general', en: 'Stage General (All Team)', ar: 'المنصة العامة (الفريق فقط)' },
  { value: 'public_approved', en: 'Public Approved (Connect)', ar: 'عام معتمد (Connect)', isPublic: true },
];

export const ConnectStageSection: React.FC<{
  lang: UILanguage;
  state: PresentationState;
  subTab?: ConnectStageSubTab;
  onChangeSubTab?: (tab: ConnectStageSubTab) => void;
  onRefreshState?: () => void;
}> = ({ lang, state, subTab: externalSubTab, onChangeSubTab, onRefreshState }) => {
  const isAr = lang === 'ar';
  const [internalTab, setInternalTab] = useState<ConnectStageSubTab>('connect');
  const activeTab = externalSubTab ?? internalTab;
  const setActiveTab = (tab: ConnectStageSubTab) => {
    setInternalTab(tab);
    onChangeSubTab?.(tab);
  };

  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const notify = (msg: string, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setFeedback('');
    } else {
      setFeedback(msg);
      setErrorMsg('');
    }
    window.setTimeout(() => {
      setFeedback('');
      setErrorMsg('');
    }, 4500);
  };

  // === QR Management State ===
  const [qrItems, setQrItems] = useState<QrAccessItem[]>([]);
  const [projectorOverlay, setProjectorOverlay] = useState<ProjectorQrOverlay | null>(
    state.projectorQrOverlay || null
  );
  const [qrLoading, setQrLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewQr, setPreviewQr] = useState<QrAccessItem | null>(null);
  const [qrInstruction, setQrInstruction] = useState('');
  const [qrServiceTitle, setQrServiceTitle] = useState('');

  // === Connect Interactions State ===
  const [interactions, setInteractions] = useState<InteractionItem[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  // === Stage Publishing State ===
  const [stagePubs, setStagePubs] = useState<StagePub[]>([]);
  const [spTitle, setSpTitle] = useState('');
  const [spBody, setSpBody] = useState('');
  const [spSpeaker, setSpSpeaker] = useState('');
  const [spRole, setSpRole] = useState<'all_stage' | 'worship_leader' | 'speaker'>('all_stage');
  const [previewStagePub, setPreviewStagePub] = useState<StagePub | null>(null);

  // === Speaker Handoff State ===
  const [handoffHistory, setHandoffHistory] = useState<HandoffMsg[]>([]);
  const [hoFrom, setHoFrom] = useState('');
  const [hoTo, setHoTo] = useState('');
  const [hoSegment, setHoSegment] = useState('');
  const [hoMsg, setHoMsg] = useState('');

  // === Stage Alerts (Existing table) ===
  const [stageAlerts, setStageAlerts] = useState<StageAnnouncement[]>([]);
  const [alertText, setAlertText] = useState('');

  // === Unified Notes State ===
  const [notes, setNotes] = useState<LiveServiceNote[]>([]);
  const [noteFilter, setNoteFilter] = useState<'all' | NoteVisibility>('all');
  const [noteText, setNoteText] = useState('');
  const [noteSegment, setNoteSegment] = useState('');
  const [noteVisibility, setNoteVisibility] = useState<NoteVisibility>('private_service');

  // === Audit & Sync State ===
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);

  useEffect(() => {
    setProjectorOverlay(state.projectorQrOverlay || null);
  }, [state.projectorQrOverlay]);

  const loadQr = useCallback(async () => {
    setQrLoading(true);
    try {
      const json = await studioFetch<{
        items: QrAccessItem[];
        projectorQrOverlay: ProjectorQrOverlay | null;
      }>('/api/phase2/qr/access-types');
      setQrItems(json.items || []);
      setProjectorOverlay(json.projectorQrOverlay || null);
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setQrLoading(false);
    }
  }, []);

  const loadInteractions = useCallback(async () => {
    try {
      const json = await studioFetch<{ interactions: InteractionItem[] }>('/api/phase2/connect/interactions');
      setInteractions(json.interactions || []);
    } catch {
      // ignore transient
    }
  }, []);

  const loadStageData = useCallback(async () => {
    try {
      const [pubsRes, hoRes, notesRes, alertsRes] = await Promise.all([
        studioFetch<{ publications: StagePub[] }>('/api/phase2/stage/publications'),
        studioFetch<{ history: HandoffMsg[] }>('/api/phase2/stage/handoff/status'),
        studioFetch<{ notes: LiveServiceNote[] }>(
          `/api/phase2/notes${noteFilter !== 'all' ? `?visibility=${noteFilter}` : ''}`
        ),
        studioFetch<StageAnnouncement[]>('/api/stage/announcements'),
      ]);
      setStagePubs(pubsRes.publications || []);
      setHandoffHistory(hoRes.history || []);
      setNotes(notesRes.notes || []);
      setStageAlerts(Array.isArray(alertsRes) ? alertsRes : []);
    } catch {
      // ignore transient
    }
  }, [noteFilter]);

  const loadAudit = useCallback(async () => {
    try {
      const json = await studioFetch<{ logs: AuditEntry[] }>('/api/phase2/audit?limit=15');
      setAuditLogs(json.logs || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'qr') {
      loadQr();
      loadAudit();
    } else if (activeTab === 'connect') {
      loadInteractions();
      loadAudit();
    } else {
      loadStageData();
      loadAudit();
    }
  }, [activeTab, loadQr, loadInteractions, loadStageData, loadAudit]);

  // === QR Actions ===
  const handleCopyUrl = async (item: QrAccessItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.tokenId);
      window.setTimeout(() => setCopiedId(null), 2000);
      notify(isAr ? 'تم نسخ الرابط الآمن.' : 'Scoped link copied.');
    } catch {
      notify(isAr ? 'تعذر نسخ الرابط.' : 'Could not copy link.', true);
    }
  };

  const handleDownloadQr = (item: QrAccessItem) => {
    const a = document.createElement('a');
    a.href = item.qrDataUrl;
    a.download = `churchly-${item.accessType}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleRegenerateQr = async (item: QrAccessItem) => {
    try {
      await studioFetch(`/api/phase2/qr/${item.accessType}/regenerate`, {
        method: 'POST',
        body: JSON.stringify({ roomSlug: item.roomSlug }),
      });
      await loadQr();
      await loadAudit();
      notify(isAr ? 'تم تجديد رمز QR وإلغاء الرمز السابق.' : 'QR code rotated; previous link revoked.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleRevokeQr = async (item: QrAccessItem) => {
    try {
      await studioFetch(`/api/phase2/qr/${item.tokenId}/revoke`, { method: 'POST' });
      await loadQr();
      await loadAudit();
      onRefreshState?.();
      notify(isAr ? 'تم إلغاء صلاحية الرمز فوراً.' : 'QR token revoked immediately.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleShowOnProjector = async (item: QrAccessItem, customInstruction?: string, customTitle?: string) => {
    try {
      const res = await studioFetch<{ overlay: ProjectorQrOverlay }>('/api/phase2/projector-qr/show', {
        method: 'POST',
        body: JSON.stringify({
          accessType: item.accessType,
          roomSlug: item.roomSlug,
          title: isAr ? item.labelAr : item.labelEn,
          instruction: customInstruction || undefined,
          serviceTitle: customTitle || state.stageDisplay?.activeServiceTitle || undefined,
        }),
      });
      setProjectorOverlay(res.overlay);
      setPreviewQr(null);
      onRefreshState?.();
      loadAudit();
      notify(isAr ? 'تم عرض رمز QR فوق الشاشة دون تغيير الشريحة الحالية.' : 'QR overlay displayed without changing current slide.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleHideFromProjector = async () => {
    try {
      await studioFetch('/api/phase2/projector-qr/hide', { method: 'POST' });
      setProjectorOverlay(null);
      onRefreshState?.();
      loadAudit();
      notify(isAr ? 'تم إخفاء رمز QR واستعادة العرض.' : 'QR overlay hidden; live slide restored.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  // === Connect Interaction Actions ===
  const handleRespondInteraction = async (
    item: InteractionItem,
    opts: { status?: InteractionItem['status']; publishToConnect?: boolean }
  ) => {
    try {
      const responseText = replyDrafts[item.id] ?? item.response_text ?? '';
      await studioFetch(`/api/phase2/connect/interactions/${item.id}/respond`, {
        method: 'POST',
        body: JSON.stringify({
          responseText,
          status: opts.status,
          publishToConnect: opts.publishToConnect,
        }),
      });
      await loadInteractions();
      loadAudit();
      notify(
        opts.publishToConnect
          ? isAr
            ? 'تم نشر الرد في Churchly Connect.'
            : 'Response published to Churchly Connect.'
          : isAr
          ? 'تم تحديث حالة السؤال.'
          : 'Interaction updated.'
      );
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  // === Stage Publication Actions ===
  const handleCreateStagePub = async (e: React.FormEvent, publishNow = false) => {
    e.preventDefault();
    if (!spTitle.trim()) return;
    try {
      await studioFetch('/api/phase2/stage/publications', {
        method: 'POST',
        body: JSON.stringify({
          title: spTitle.trim(),
          body: spBody.trim(),
          speakerName: spSpeaker.trim(),
          targetRole: spRole,
          status: publishNow ? 'published' : 'draft',
        }),
      });
      setSpTitle('');
      setSpBody('');
      setSpSpeaker('');
      await loadStageData();
      loadAudit();
      notify(
        publishNow
          ? isAr
            ? 'تم النشر على المنصة الخاصة فقط.'
            : 'Published strictly to private Stage.'
          : isAr
          ? 'تم حفظ المسودة الخاصة.'
          : 'Saved as private Stage draft.'
      );
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleToggleStagePub = async (pub: StagePub) => {
    try {
      const nextStatus = pub.status === 'published' ? 'unpublished' : 'published';
      await studioFetch(`/api/phase2/stage/publications/${pub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadStageData();
      loadAudit();
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleDeleteStagePub = async (id: number) => {
    try {
      await studioFetch(`/api/phase2/stage/publications/${id}`, { method: 'DELETE' });
      await loadStageData();
      loadAudit();
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  // === Speaker Handoff Actions ===
  const handleDispatchHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hoTo.trim()) return;
    try {
      await studioFetch('/api/phase2/stage/handoff', {
        method: 'POST',
        body: JSON.stringify({
          fromSpeaker: hoFrom.trim() || undefined,
          toSpeaker: hoTo.trim(),
          segmentTitle: hoSegment.trim() || undefined,
          message: hoMsg.trim() || undefined,
        }),
      });
      setHoTo('');
      setHoMsg('');
      setHoSegment('');
      await loadStageData();
      loadAudit();
      onRefreshState?.();
      notify(isAr ? 'تم إرسال رسالة تسليم المنصة الخاصة.' : 'Speaker handoff sent privately to Stage.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  // === Unified Notes Actions ===
  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    try {
      await studioFetch('/api/phase2/notes', {
        method: 'POST',
        body: JSON.stringify({
          note_text: noteText.trim(),
          segment_title: noteSegment.trim(),
          visibility: noteVisibility,
          service_plan_id: state.stageDisplay?.activeServicePlanId || null,
        }),
      });
      setNoteText('');
      setNoteSegment('');
      await loadStageData();
      loadAudit();
      notify(
        noteVisibility === 'public_approved'
          ? isAr
            ? 'تم حفظ الملاحظة ونشرها كعام معتمد.'
            : 'Note saved and explicitly published as public approved.'
          : isAr
          ? 'تم حفظ الملاحظة بشكل خاص.'
          : 'Note saved privately.'
      );
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      await studioFetch(`/api/phase2/notes/${id}`, { method: 'DELETE' });
      await loadStageData();
      loadAudit();
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleSendStageAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertText.trim()) return;
    try {
      await studioFetch('/api/stage/announcements', {
        method: 'POST',
        body: JSON.stringify({ message: alertText.trim(), priority: 'normal' }),
      });
      setAlertText('');
      await loadStageData();
      notify(isAr ? 'تم إرسال تنبيه خاص للمنصة.' : 'Private Stage alert sent.');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const tabs: Array<{ id: ConnectStageSubTab; label: string; icon: typeof Globe; testId: string }> = [
    {
      id: 'connect',
      label: isAr ? 'Churchly Connect (الجمهور)' : 'Churchly Connect',
      icon: Globe,
      testId: 'connect-stage-tab-connect',
    },
    {
      id: 'stage',
      label: isAr ? 'المنصة (خاص بالفريق)' : 'Stage (Private)',
      icon: Lock,
      testId: 'connect-stage-tab-stage',
    },
    {
      id: 'qr',
      label: isAr ? 'مركز رموز QR' : 'QR Management',
      icon: QrCode,
      testId: 'connect-stage-tab-qr',
    },
  ];

  const activeOverlayType = projectorOverlay?.visible ? projectorOverlay.accessType : null;

  return (
    <div className="space-y-5" data-testid="connect-stage-workspace">
      {/* Header & Unified Sub-Workspace Navigation */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)] tracking-tight">
            {isAr ? 'CONNECT & المنصة' : 'CONNECT & STAGE'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'مساحة موحدة بنطاقي نشر منفصلين تماماً: محتوى الجمهور العام وعمليات الفريق الخاصة.'
              : 'Unified workspace with two isolated publishing destinations: public congregation Connect and private team Stage.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projectorOverlay?.visible && (
            <button
              type="button"
              data-testid="projector-qr-quick-hide"
              onClick={handleHideFromProjector}
              className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-semibold bg-[var(--semantic-danger-solid)] text-white cursor-pointer"
            >
              <MonitorOff className="w-3.5 h-3.5" />
              <span>{isAr ? 'إخفاء QR من الشاشة' : 'Hide QR Overlay'}</span>
            </button>
          )}
          <a
            href="/connect"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl studio-btn-secondary text-xs font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'فتح Connect' : 'Open /connect'}</span>
          </a>
          <a
            href="/stage"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl studio-btn-secondary text-xs font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[var(--accent-brass)]" />
            <span>{isAr ? 'فتح Stage' : 'Open /stage'}</span>
          </a>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {(feedback || errorMsg) && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium ${
            errorMsg
              ? 'border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-solid)]/10 text-[var(--semantic-danger)]'
              : 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-ink)]'
          }`}
        >
          {errorMsg || feedback}
        </div>
      )}

      <AnimatedTabBar
        layoutId="connect-stage-subtab-indicator"
        tabs={tabs.map((t) => ({
          id: t.id,
          label: t.label,
          icon: t.icon,
          testId: t.testId,
        }))}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as ConnectStageSubTab)}
      />

      <SectionTransition transitionKey={activeTab}>
        {/* ================================================================ */}
        {/* A. CHURCHLY CONNECT — AUDIENCE-FACING WORKSPACE                  */}
        {/* ================================================================ */}
        {activeTab === 'connect' && (
          <div className="space-y-5" data-testid="connect-workspace">
            <div className="studio-card p-4 flex flex-wrap items-center justify-between gap-3 border-s-4 border-s-[var(--accent-primary)]">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent-ink)]">
                  <Globe className="w-4 h-4" />
                  <span>{isAr ? 'مساحة الجمهور العامة — Churchly Connect' : 'Public Audience Destination — Churchly Connect'}</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {isAr
                    ? 'يصل الحضور عبر /connect بشكل مستقل دون الحاجة لفتح الاستوديو. جلسات الجمهور منفصلة تماماً عن صلاحيات الاستوديو.'
                    : 'Attendees access /connect independently without an open Studio session. Audience device sessions never grant Studio or Stage access.'}
                </p>
              </div>
              <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
                {isAr ? 'حالة الحسابات: جلسة جهاز محلية' : 'Identity: Scoped Device Session'}
              </div>
            </div>

            {/* Reuse existing ConnectPublishPanel preserving all existing test IDs */}
            <ConnectPublishPanel lang={lang} />

            {/* Audience Interactions & Operator Responses */}
            <div className="studio-card p-5 space-y-4" data-testid="connect-interactions-panel">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[var(--accent-ink)]" />
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {isAr ? 'أسئلة وتفاعلات الجمهور والردود' : 'Audience Interactions & Operator Responses'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={loadInteractions}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg studio-btn-secondary text-xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                </button>
              </div>

              {interactions.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                  {isAr ? 'لا توجد أسئلة واردة من الحضور بعد.' : 'No audience questions received yet.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {interactions.map((item) => {
                    const delMeta = DELIVERY_META[item.delivery_status] || DELIVERY_META.received;
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">
                            {item.author_label || (isAr ? 'ضيف' : 'Guest')}
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className={`font-semibold ${delMeta.cls}`}>
                              {isAr ? delMeta.ar : delMeta.en}
                            </span>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                            <span className="text-[var(--text-muted)]">{item.status}</span>
                          </div>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {item.question_text}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={replyDrafts[item.id] ?? item.response_text ?? ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder={isAr ? 'اكتب رد الاستوديو...' : 'Write operator response...'}
                            className="flex-1 min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleRespondInteraction(item, { status: 'answered', publishToConnect: true })
                            }
                            className="px-3 min-h-[40px] rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {isAr ? 'رد ونشر' : 'Reply & Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleRespondInteraction(item, { status: 'dismissed', publishToConnect: false })
                            }
                            className="px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs cursor-pointer"
                          >
                            {isAr ? 'تجاهل' : 'Dismiss'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* B. STAGE — PRIVATE TEAM-FACING WORKSPACE                         */}
        {/* ================================================================ */}
        {activeTab === 'stage' && (
          <div className="space-y-5" data-testid="stage-workspace">
            <div className="studio-surface rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 border-[color-mix(in_srgb,var(--accent-champagne)_38%,transparent)]">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-brass)]" />
                  <span>{isAr ? 'مساحة المنصة الخاصة — محمية من الخادم' : 'Private Stage Destination — Server-Enforced Auth'}</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {isAr
                    ? 'لا تظهر منشورات المنصة أو تسليم المتكلمين أو الملاحظات الخاصة للجمهور أو روابط Connect إطلاقاً.'
                    : 'Stage publications, speaker handoffs, and private notes are strictly isolated from Connect and public QR tokens.'}
                </p>
              </div>
              <span className="text-[11px] font-medium text-[var(--accent-brass)]">
                {isAr ? 'مرئي للفريق المصرح فقط' : 'Authorized Team Only'}
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {/* Stage Publishing */}
              <div className="studio-card p-5 space-y-4" data-testid="stage-publishing-panel">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[var(--accent-brass)]" />
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {isAr ? 'نشر خاص على المنصة' : 'Stage Private Publishing'}
                  </h3>
                </div>

                <form onSubmit={(e) => handleCreateStagePub(e, true)} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      data-testid="stage-pub-title-input"
                      value={spTitle}
                      onChange={(e) => setSpTitle(e.target.value)}
                      placeholder={isAr ? 'عنوان التوجيه أو الملاحظة...' : 'Stage item title...'}
                      className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                    />
                    <select
                      data-testid="stage-pub-role-select"
                      value={spRole}
                      onChange={(e) => setSpRole(e.target.value as 'all_stage' | 'worship_leader' | 'speaker')}
                      className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                    >
                      <option value="all_stage">{isAr ? 'كل فريق المنصة' : 'All Stage Team'}</option>
                      <option value="worship_leader">{isAr ? 'قائد الترنيم فقط' : 'Worship Leader Only'}</option>
                      <option value="speaker">{isAr ? 'المتكلم / الواعظ فقط' : 'Speaker Only'}</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={spSpeaker}
                    onChange={(e) => setSpSpeaker(e.target.value)}
                    placeholder={isAr ? 'اسم الخادم / المتكلم (اختياري)' : 'Speaker or leader name (optional)'}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <textarea
                    rows={3}
                    data-testid="stage-pub-body-input"
                    value={spBody}
                    onChange={(e) => setSpBody(e.target.value)}
                    placeholder={isAr ? 'التفاصيل الخاصة بالمنصة...' : 'Private stage cue details...'}
                    className="w-full p-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      data-testid="stage-pub-publish-btn"
                      className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isAr ? 'نشر للمنصة (خاص)' : 'Publish to Stage (Private)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleCreateStagePub(e, false)}
                      className="px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs cursor-pointer"
                    >
                      {isAr ? 'حفظ كمسودة' : 'Save Draft'}
                    </button>
                  </div>
                </form>

                <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                  {stagePubs.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-3">
                      {isAr ? 'لا توجد منشورات خاصة للمنصة بعد.' : 'No private Stage publications yet.'}
                    </p>
                  ) : (
                    stagePubs.map((pub) => (
                      <div
                        key={pub.id}
                        className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {pub.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                            <span>{pub.target_role}</span>
                            <span aria-hidden="true">·</span>
                            <span className={pub.status === 'published' ? 'text-[var(--semantic-live)] font-medium' : ''}>
                              {pub.status}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{isAr ? 'خاص' : 'private_stage'}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewStagePub(pub)}
                            aria-label="Preview"
                            className="p-2 rounded-lg hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStagePub(pub)}
                            aria-label="Toggle publish"
                            className="p-2 rounded-lg hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] cursor-pointer"
                          >
                            {pub.status === 'published' ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Check className="w-3.5 h-3.5 text-[var(--semantic-live)]" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStagePub(pub.id)}
                            aria-label="Delete"
                            className="p-2 rounded-lg hover:bg-[var(--bg-surface)] text-[var(--semantic-danger)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Speaker Handoff Integrated Inside Stage Messages */}
              <div className="studio-card p-5 space-y-4" data-testid="stage-handoff-panel">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[var(--accent-ink)]" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {isAr ? 'تسليم المنصة (Speaker Handoff)' : 'Speaker Handoff (Stage Messages)'}
                    </h3>
                  </div>
                  {state.speakerHandoff?.activeHandoff && (
                    <span
                      className={`text-[11px] font-semibold ${
                        state.speakerHandoff.activeHandoff.acknowledged
                          ? 'text-[var(--semantic-live)]'
                          : 'text-[var(--accent-brass)]'
                      }`}
                    >
                      {state.speakerHandoff.activeHandoff.acknowledged
                        ? isAr
                          ? 'تم الاستلام'
                          : 'Received'
                        : isAr
                        ? 'بانتظار التأكيد'
                        : 'Pending Ack'}
                    </span>
                  )}
                </div>

                <form onSubmit={handleDispatchHandoff} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={hoFrom}
                      onChange={(e) => setHoFrom(e.target.value)}
                      placeholder={
                        isAr
                          ? `المتكلم الحالي (${state.speakerHandoff?.currentSpeaker || '—'})`
                          : `Current speaker (${state.speakerHandoff?.currentSpeaker || '—'})`
                      }
                      className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                    />
                    <input
                      type="text"
                      required
                      data-testid="stage-handoff-to-input"
                      value={hoTo}
                      onChange={(e) => setHoTo(e.target.value)}
                      placeholder={isAr ? 'المتكلم التالي...' : 'Next speaker...'}
                      className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <input
                    type="text"
                    value={hoSegment}
                    onChange={(e) => setHoSegment(e.target.value)}
                    placeholder={isAr ? 'الفقرة / سياق الخدمة' : 'Segment / service context'}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    data-testid="stage-handoff-msg-input"
                    value={hoMsg}
                    onChange={(e) => setHoMsg(e.target.value)}
                    placeholder={isAr ? 'رسالة خاصة للمتكلم التالي...' : 'Private handoff message...'}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    data-testid="stage-handoff-send-btn"
                    className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إرسال تسليم المنصة' : 'Send Speaker Handoff'}</span>
                  </button>
                </form>

                {/* Quick Stage Alert */}
                <form onSubmit={handleSendStageAlert} className="pt-3 border-t border-[var(--border-hairline)] flex gap-2">
                  <input
                    type="text"
                    value={alertText}
                    onChange={(e) => setAlertText(e.target.value)}
                    placeholder={isAr ? 'تنبيه سريع لشاشة المنصة...' : 'Quick private Stage alert...'}
                    className="flex-1 min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                  />
                  <button
                    type="submit"
                    className="px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    {isAr ? 'إرسال' : 'Alert'}
                  </button>
                </form>

                {stageAlerts.length > 0 && (
                  <div className="text-[11px] text-[var(--text-muted)] space-y-1">
                    {stageAlerts.slice(0, 3).map((a) => (
                      <div key={a.id} className="truncate">
                        • {a.message}
                      </div>
                    ))}
                  </div>
                )}

                {handoffHistory.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)] max-h-40 overflow-y-auto">
                    {handoffHistory.slice(0, 6).map((h) => {
                      const dm = DELIVERY_META[h.delivery_status] || DELIVERY_META.published;
                      return (
                        <div key={h.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[var(--text-secondary)] truncate">
                            {h.from_speaker ? `${h.from_speaker} → ` : ''}
                            <strong>{h.to_speaker}</strong>
                            {h.message ? ` — ${h.message}` : ''}
                          </span>
                          <span className={`shrink-0 font-semibold ${dm.cls}`}>
                            {isAr ? dm.ar : dm.en}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Unified Notes System (Explicit Visibility — Never Auto-Public) */}
            <div className="studio-card p-5 space-y-4" data-testid="unified-notes-panel">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--accent-ink)]" />
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {isAr ? 'الملاحظات الموحدة (تحديد الوجهة صراحةً)' : 'Unified Notes (Explicit Visibility Destination)'}
                  </h3>
                </div>
                <select
                  aria-label="Filter notes visibility"
                  value={noteFilter}
                  onChange={(e) => setNoteFilter(e.target.value as 'all' | NoteVisibility)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                >
                  <option value="all">{isAr ? 'كل الوجهات' : 'All Destinations'}</option>
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {isAr ? opt.ar : opt.en}
                    </option>
                  ))}
                </select>
              </div>

              <form onSubmit={handleSaveNote} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={noteSegment}
                  onChange={(e) => setNoteSegment(e.target.value)}
                  placeholder={isAr ? 'الفقرة المرتبطة (اختياري)' : 'Linked section (optional)'}
                  className="md:col-span-3 min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                />
                <select
                  data-testid="unified-note-visibility-select"
                  value={noteVisibility}
                  onChange={(e) => setNoteVisibility(e.target.value as NoteVisibility)}
                  className="md:col-span-3 min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                >
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {isAr ? opt.ar : opt.en}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  data-testid="unified-note-text-input"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder={isAr ? 'اكتب الملاحظة...' : 'Write service note...'}
                  className="md:col-span-4 min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                />
                <button
                  type="submit"
                  data-testid="unified-note-save-btn"
                  className="md:col-span-2 min-h-[40px] px-3 rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
                >
                  {isAr ? 'حفظ الملاحظة' : 'Save Note'}
                </button>
              </form>

              <div className="space-y-2 max-h-64 overflow-y-auto">
                {notes.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] text-center py-4">
                    {isAr ? 'لا توجد ملاحظات ضمن هذا الفلتر.' : 'No notes in this visibility view.'}
                  </p>
                ) : (
                  notes.map((n) => {
                    const vMeta = VISIBILITY_OPTIONS.find((v) => v.value === (n.visibility || 'private_service'));
                    return (
                      <div
                        key={n.id}
                        className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs text-[var(--text-primary)]">{n.note_text}</div>
                          <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                            <span className={vMeta?.isPublic ? 'text-[var(--semantic-live)] font-medium' : 'text-[var(--accent-brass)] font-medium'}>
                              {isAr ? vMeta?.ar : vMeta?.en}
                            </span>
                            {n.segment_title && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{n.segment_title}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label="Delete note"
                          className="p-2 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* C. QR MANAGEMENT CENTER — EXACTLY 3 PRIMARY ACCESS TYPES         */}
        {/* ================================================================ */}
        {activeTab === 'qr' && (
          <div className="space-y-5" data-testid="qr-management-center">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'ثلاثة رموز QR محددة الصلاحية ومؤقتة ومشفرة من الخادم. لا تحتوي الرموز على أي أسرار إدارية.'
                  : 'Three scoped, expiring, revocable QR access links validated server-side. No admin secrets are ever embedded in QR codes.'}
              </p>
              <button
                type="button"
                onClick={loadQr}
                disabled={qrLoading}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg studio-btn-secondary text-xs cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                <span>{isAr ? 'تحديث الرموز' : 'Refresh'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {qrItems.map((item) => {
                const isOnProjector = activeOverlayType === item.accessType;
                return (
                  <article
                    key={item.accessType}
                    data-testid={`qr-card-${item.accessType}`}
                    className="studio-card p-5 flex flex-col gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-ink)]">
                          {item.visibilityScope === 'public_connect'
                            ? isAr
                              ? 'عام · جمهور'
                              : 'Public · Audience'
                            : isAr
                            ? 'خاص · فريق'
                            : 'Private · Team'}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                          {item.connectedClients} {isAr ? 'متصل' : 'connected'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-[var(--text-primary)]">
                        {isAr ? item.labelAr : item.labelEn}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {isAr ? item.audienceAr : item.audienceEn}
                      </p>
                    </div>

                    <div className="mx-auto p-3 rounded-2xl bg-white border border-[var(--border-hairline)] shadow-[var(--shadow-sm)]">
                      <img
                        src={item.qrDataUrl}
                        alt={`${item.labelEn} QR Code`}
                        className="w-44 h-44 object-contain"
                      />
                    </div>

                    <div className="text-[11px] text-[var(--text-muted)] space-y-1">
                      <div className="truncate font-mono-tabular bg-[var(--bg-surface-subtle)] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)]">
                        {item.url}
                      </div>
                      <div className="flex items-center justify-between font-mono-tabular">
                        <span>{isAr ? 'ينتهي:' : 'Expires:'} {new Date(item.expiresAt).toLocaleString()}</span>
                        <span>#{item.tokenPrefix}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mt-auto">
                      <button
                        type="button"
                        data-testid={`qr-copy-${item.accessType}`}
                        onClick={() => handleCopyUrl(item)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        {copiedId === item.tokenId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isAr ? 'نسخ الرابط' : 'Copy Link'}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`qr-download-${item.accessType}`}
                        onClick={() => handleDownloadQr(item)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تنزيل PNG' : 'Download'}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`qr-preview-${item.accessType}`}
                        onClick={() => {
                          setPreviewQr(item);
                          setQrServiceTitle(state.stageDisplay?.activeServiceTitle || '');
                          setQrInstruction('');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isAr ? 'معاينة' : 'Preview'}</span>
                      </button>
                      {isOnProjector ? (
                        <button
                          type="button"
                          data-testid={`qr-hide-projector-${item.accessType}`}
                          onClick={handleHideFromProjector}
                          className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg bg-[var(--semantic-danger-solid)] text-white text-xs font-semibold cursor-pointer"
                        >
                          <MonitorOff className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إخفاء' : 'Hide'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`qr-show-projector-${item.accessType}`}
                          onClick={() => handleShowOnProjector(item)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
                        >
                          <Monitor className="w-3.5 h-3.5" />
                          <span>{isAr ? 'عرض على الشاشة' : 'Projector'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`qr-regenerate-${item.accessType}`}
                        onClick={() => handleRegenerateQr(item)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تجديد' : 'Regenerate'}</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`qr-revoke-${item.accessType}`}
                        onClick={() => handleRevokeQr(item)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg border border-[var(--semantic-danger)]/40 text-[var(--semantic-danger)] text-xs font-medium hover:bg-[var(--semantic-danger-solid)]/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{isAr ? 'إلغاء' : 'Revoke'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </SectionTransition>

      {/* Compact Recent Audit Activity */}
      {auditLogs.length > 0 && (
        <div className="studio-card p-4 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {isAr ? 'سجل الإجراءات الأخير' : 'Recent Publishing & Security Activity'}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1 text-[11px] text-[var(--text-secondary)]">
            {auditLogs.slice(0, 6).map((log) => (
              <div key={log.id} className="flex items-center justify-between gap-2 truncate">
                <span className="truncate">
                  {log.action} · {log.destination || log.target_type}
                </span>
                <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                  {log.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* QR Preview & Projector Display Modal */}
      {previewQr && (
        <AnimatedModal open={Boolean(previewQr)} onClose={() => setPreviewQr(null)} ariaLabel={isAr ? previewQr.labelAr : previewQr.labelEn}>
          <div className="space-y-4 text-center p-5 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-hairline)]">
            <h3 className="text-base font-bold text-[var(--text-primary)]">{isAr ? previewQr.labelAr : previewQr.labelEn}</h3>
            <div className="mx-auto inline-block p-4 rounded-2xl bg-white border border-[var(--border-hairline)] shadow-[var(--shadow-sm)]">
              <img src={previewQr.qrDataUrl} alt={previewQr.labelEn} className="w-56 h-56 mx-auto" />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr ? previewQr.audienceAr : previewQr.audienceEn}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-start">
              <input
                type="text"
                value={qrServiceTitle}
                onChange={(e) => setQrServiceTitle(e.target.value)}
                placeholder={isAr ? 'عنوان الخدمة (اختياري)' : 'Optional service title'}
                className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              />
              <input
                type="text"
                value={qrInstruction}
                onChange={(e) => setQrInstruction(e.target.value)}
                placeholder={isAr ? 'تعليمات مختصرة على الشاشة' : 'Short instruction on projector'}
                className="min-h-[40px] px-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              />
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => handleShowOnProjector(previewQr, qrInstruction, qrServiceTitle)}
                className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg studio-btn-primary text-xs font-semibold cursor-pointer"
              >
                <Monitor className="w-4 h-4" />
                <span>{isAr ? 'عرض على البروجيكتور' : 'Show on Projector'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewQr(null)}
                className="px-4 min-h-[40px] rounded-lg studio-btn-secondary text-xs cursor-pointer"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </AnimatedModal>
      )}

      {/* Stage Publication Preview Modal */}
      {previewStagePub && (
        <AnimatedModal open={Boolean(previewStagePub)} onClose={() => setPreviewStagePub(null)} ariaLabel={previewStagePub.title}>
          <div className="space-y-3 text-start p-5 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-hairline)]">
            <h3 className="text-base font-bold text-[var(--text-primary)]">{previewStagePub.title}</h3>
            <div className="text-[11px] font-semibold text-[var(--accent-brass)]">
              {isAr ? 'خاص بالمنصة فقط — لا يُنشر للجمهور' : 'PRIVATE STAGE ONLY — Never shown on Connect'}
            </div>
            <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
              {previewStagePub.body || previewStagePub.summary || '—'}
            </p>
            <div className="text-[11px] text-[var(--text-muted)]">
              Target: {previewStagePub.target_role} · Status: {previewStagePub.status}
            </div>
          </div>
        </AnimatedModal>
      )}
    </div>
  );
};
