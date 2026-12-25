// © 2026 Jonathan. All Rights Reserved.
// Operator panel for Group 5 Congregation Interaction (#29-#35) + Group 6 Stage Announcements (#39).
import React, { useEffect, useState } from 'react';
import { BellRing, Check, HelpCircle, MessageSquare, Pencil, QrCode, RefreshCw, RotateCcw, Send, Trash2, Vote } from 'lucide-react';
import { studioFetch } from '../utils/studioApi';
import type { UILanguage } from '../shared/types';

interface PollItem {
  id: number;
  question: string;
  options: string[];
  counts: number[];
  totalVotes: number;
  status: 'draft' | 'active' | 'closed';
}

interface QuestionItem {
  id: number;
  author_label: string;
  question_text: string;
  status: 'pending' | 'approved' | 'answered' | 'dismissed';
}

interface QuizItem {
  id: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  scriptureRef: string;
  status: 'draft' | 'active' | 'revealed' | 'closed';
  totalResponses: number;
  correctResponses: number;
}

interface StageAnnouncement {
  id: number;
  message: string;
  priority: 'normal' | 'urgent';
  active?: number;
}

export const CongregationPanel: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [qr, setQr] = useState<{ audienceUrl: string; qrDataUrl: string; expiresAt?: string } | null>(null);
  const [polls, setPolls] = useState<PollItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [stageAlerts, setStageAlerts] = useState<StageAnnouncement[]>([]);

  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState('نعم, لا, غير متأكد');
  const [quizPrompt, setQuizPrompt] = useState('');
  const [quizOpts, setQuizOpts] = useState('تكوين, خروج, يوحنا, مزامير');
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizRef, setQuizRef] = useState('');
  const [stageMsg, setStageMsg] = useState('');
  const [stagePriority, setStagePriority] = useState<'normal' | 'urgent'>('normal');
  const [editingStageId, setEditingStageId] = useState<number | null>(null);
  const [editingStageMsg, setEditingStageMsg] = useState('');
  const [editingStagePriority, setEditingStagePriority] = useState<'normal' | 'urgent'>('normal');
  const [interactionEnabled, setInteractionEnabled] = useState(true);

  const refresh = async () => {
    try {
      const [qrData, pData, qData, zData, aData, iData] = await Promise.all([
        studioFetch<{ audienceUrl: string; qrDataUrl: string; expiresAt?: string }>('/api/congregation/qr').catch(() => null),
        studioFetch<PollItem[]>('/api/congregation/polls').catch(() => null),
        studioFetch<QuestionItem[]>('/api/congregation/questions').catch(() => null),
        studioFetch<QuizItem[]>('/api/congregation/quizzes').catch(() => null),
        studioFetch<StageAnnouncement[]>('/api/stage/announcements?all=true').catch(() => null),
        fetch('/api/congregation/interaction-settings').then((r) => (r.ok ? r.json() : null)),
      ]);
      if (qrData) setQr(qrData);
      if (Array.isArray(pData)) setPolls(pData);
      if (Array.isArray(qData)) setQuestions(qData);
      if (Array.isArray(zData)) setQuizzes(zData);
      if (Array.isArray(aData)) setStageAlerts(aData);
      if (iData && typeof iData.interactionEnabled === 'boolean') setInteractionEnabled(iData.interactionEnabled);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = pollOpts.split(',').map((s) => s.trim()).filter(Boolean);
    if (!pollQ.trim() || options.length < 2) return;
    await studioFetch('/api/congregation/polls', {
      method: 'POST',
      body: JSON.stringify({ question: pollQ, options }),
    });
    setPollQ('');
    refresh();
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    const options = quizOpts.split(',').map((s) => s.trim()).filter(Boolean);
    if (!quizPrompt.trim() || options.length < 2) return;
    await studioFetch('/api/congregation/quizzes', {
      method: 'POST',
      body: JSON.stringify({
        prompt: quizPrompt,
        options,
        correctIndex: quizCorrect,
        scriptureRef: quizRef,
      }),
    });
    setQuizPrompt('');
    setQuizRef('');
    refresh();
  };

  const handleSendStageAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stageMsg.trim()) return;
    await studioFetch('/api/stage/announcements', {
      method: 'POST',
      body: JSON.stringify({ message: stageMsg, priority: stagePriority }),
    });
    setStageMsg('');
    refresh();
  };

  return (
    <div data-testid="congregation-panel" className="space-y-4">
      <div className="studio-surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs">
          <div className="font-bold text-[var(--text-primary)]">
            {isAr ? 'حالة التفاعل المباشر للجماعة' : 'Live Service Interaction'}
          </div>
          <div className="text-[var(--text-secondary)]">
            {interactionEnabled
              ? isAr ? 'مفعّل — يمكن للحضور التصويت وإرسال الأسئلة.' : 'Enabled — congregation can vote and submit questions.'
              : isAr ? 'متوقف لهذه الخدمة — تم تعطيل الإرسال العام.' : 'Disabled for this service — public submissions paused.'}
          </div>
        </div>
        <button
          type="button"
          data-testid="toggle-interaction-enabled-btn"
          onClick={async () => {
            const next = !interactionEnabled;
            try {
              await studioFetch('/api/congregation/interaction-settings', {
                method: 'PUT',
                body: JSON.stringify({ interactionEnabled: next }),
              });
              setInteractionEnabled(next);
            } catch {
              // ignore transient error
            }
          }}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${interactionEnabled ? 'studio-btn-primary' : 'border border-[var(--border-subtle)] text-[var(--text-secondary)]'}`}
        >
          {interactionEnabled ? (isAr ? 'إيقاف مؤقت' : 'Disable') : (isAr ? 'تفعيل' : 'Enable')}
        </button>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* QR Code Audience Access */}
        <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center gap-4">
          {qr?.qrDataUrl ? (
            <img src={qr.qrDataUrl} alt="Audience QR Code" className="w-28 h-28 rounded-xl border border-[var(--border-hairline)] bg-white p-1" />
          ) : (
            <div className="w-28 h-28 rounded-xl studio-well flex items-center justify-center">
              <QrCode className="w-8 h-8 text-[var(--accent-ink)]" />
            </div>
          )}
          <div className="space-y-1.5 flex-1 min-w-[180px]">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isAr ? 'رمز QR لمشاركة الجماعة (/audience)' : 'Congregation QR Access (/audience)'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'امسح الرمز للوصول المباشر للكلمات والكتاب المقدس والاستطلاعات والمسابقة.'
                : 'Scan for instant live lyrics, Bible reading, polls, Q&A, and Scripture quizzes.'}
            </p>
            {qr?.audienceUrl && (
              <div className="space-y-1">
                <a
                  data-testid="audience-qr-url-link"
                  href={qr.audienceUrl}
                  className="inline-block text-xs font-mono-tabular text-[var(--accent-ink)] underline break-all"
                >
                  {qr.audienceUrl}
                </a>
                {qr.expiresAt && (
                  <div data-testid="qr-expires-at" className="text-[10px] text-[var(--text-secondary)]">
                    {isAr ? 'صالح حتى:' : 'Expires:'} {new Date(qr.expiresAt).toLocaleString()}
                  </div>
                )}
              </div>
            )}
            <div>
              <button
                type="button"
                data-testid="regenerate-qr-btn"
                onClick={async () => {
                  const next = await studioFetch<{ audienceUrl: string; qrDataUrl: string; expiresAt?: string }>(
                    '/api/congregation/qr/regenerate',
                    { method: 'POST' }
                  );
                  setQr(next);
                }}
                className="studio-btn-secondary px-2.5 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> {isAr ? 'تجديد رابط QR' : 'Regenerate QR'}
              </button>
            </div>
          </div>
        </div>

        {/* Stage Announcements (Isolated from /present) */}
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'تنبيهات المنصة فقط (مخفية عن الجمهور)' : 'Stage Announcements (Stage Only)'}</span>
          </h3>
          <form onSubmit={handleSendStageAlert} className="flex gap-2">
            <input
              data-testid="stage-announcement-input"
              value={stageMsg}
              onChange={(e) => setStageMsg(e.target.value)}
              placeholder={isAr ? 'رسالة سريعة للمتحدث أو الفريق...' : 'Message for stage screen...'}
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            <select
              data-testid="stage-announcement-priority"
              value={stagePriority}
              onChange={(e) => setStagePriority(e.target.value as 'normal' | 'urgent')}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5 text-xs"
            >
              <option value="normal">{isAr ? 'عادي' : 'Normal'}</option>
              <option value="urgent">{isAr ? 'عاجل' : 'Urgent'}</option>
            </select>
            <button data-testid="stage-announcement-send-btn" type="submit" className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs cursor-pointer">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {stageAlerts.map((a) => {
              const isDismissed = a.active === 0;
              return editingStageId === a.id ? (
                <div key={a.id} className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg studio-well">
                  <input
                    data-testid="stage-alert-edit-input"
                    value={editingStageMsg}
                    onChange={(e) => setEditingStageMsg(e.target.value)}
                    className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-1"
                  />
                  <select
                    value={editingStagePriority}
                    onChange={(e) => setEditingStagePriority(e.target.value as 'normal' | 'urgent')}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-1.5 py-1"
                  >
                    <option value="normal">{isAr ? 'عادي' : 'Normal'}</option>
                    <option value="urgent">{isAr ? 'عاجل' : 'Urgent'}</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await studioFetch(`/api/stage/announcements/${a.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ message: editingStageMsg, priority: editingStagePriority }),
                      });
                      setEditingStageId(null);
                      refresh();
                    }}
                    className="studio-btn-primary px-2 py-1 rounded cursor-pointer"
                  >
                    {isAr ? 'حفظ' : 'Save'}
                  </button>
                </div>
              ) : (
                <div key={a.id} data-testid={`stage-alert-row-${a.id}`} className={`flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg studio-well ${isDismissed ? 'opacity-65' : ''}`}>
                  <span className={a.priority === 'urgent' ? 'text-[var(--semantic-danger)] font-semibold' : ''}>
                    {a.message}
                    {isDismissed && (
                      <span className="text-[10px] text-[var(--text-secondary)] ms-1.5">
                        ({isAr ? 'مؤرشف' : 'Dismissed'})
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={isAr ? 'تعديل تنبيه المنصة' : 'Edit stage announcement'}
                      onClick={() => {
                        setEditingStageId(a.id);
                        setEditingStageMsg(a.message);
                        setEditingStagePriority(a.priority);
                      }}
                      className="text-[var(--text-secondary)] hover:text-[var(--accent-ink)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={isDismissed ? (isAr ? 'إعادة نشر التنبيه' : 'Reactivate stage announcement') : (isAr ? 'إخفاء التنبيه' : 'Dismiss stage announcement')}
                      onClick={async () => {
                        await studioFetch(`/api/stage/announcements/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ active: isDismissed }),
                        });
                        refresh();
                      }}
                      className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={isAr ? 'حذف تنبيه المنصة' : 'Delete stage announcement'}
                      onClick={async () => {
                        await studioFetch(`/api/stage/announcements/${a.id}`, { method: 'DELETE' });
                        refresh();
                      }}
                      className="text-[var(--text-secondary)] hover:text-[var(--semantic-danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Polls */}
      <div className="studio-surface rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Vote className="w-4 h-4 text-[var(--accent-ink)]" />
          <span>{isAr ? 'الاستطلاعات المباشرة' : 'Live Polls'}</span>
        </h3>
        <form onSubmit={handleCreatePoll} className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input
            value={pollQ}
            onChange={(e) => setPollQ(e.target.value)}
            placeholder={isAr ? 'سؤال الاستطلاع...' : 'Poll question...'}
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
          />
          <input
            value={pollOpts}
            onChange={(e) => setPollOpts(e.target.value)}
            placeholder={isAr ? 'خيارات مفصولة بفاصلة' : 'Comma-separated options'}
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
          />
          <button type="submit" className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
            {isAr ? 'إنشاء استطلاع' : 'Create Poll'}
          </button>
        </form>
        <div className="space-y-2">
          {polls.map((p) => (
            <div key={p.id} className="studio-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-[var(--text-primary)]">{p.question}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {p.status} · {p.totalVotes} {isAr ? 'صوت' : 'votes'}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {p.status !== 'active' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await studioFetch(`/api/congregation/polls/${p.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'active' }),
                      });
                      refresh();
                    }}
                    className="studio-btn-secondary px-2.5 py-1 rounded-lg cursor-pointer"
                  >
                    {isAr ? 'تفعيل' : 'Launch'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await studioFetch(`/api/congregation/polls/${p.id}/present`, { method: 'POST' });
                  }}
                  className="studio-btn-primary px-2.5 py-1 rounded-lg cursor-pointer"
                >
                  {isAr ? 'عرض النتائج' : 'Show on /present'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await studioFetch(`/api/congregation/polls/${p.id}`, { method: 'DELETE' });
                    refresh();
                  }}
                  className="studio-btn-secondary px-2 py-1 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Q&A Moderation */}
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'أسئلة الجماعة (مراجعة وعرض)' : 'Moderated Q&A'}</span>
          </h3>
          <div className="space-y-2 max-h-52 overflow-y-auto">
            {questions.map((q) => (
              <div key={q.id} className="studio-well rounded-xl p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-semibold">{q.author_label}</span>
                  <span className="text-[10px] text-[var(--accent-ink)]">{q.status}</span>
                </div>
                <p>{q.question_text}</p>
                <div className="flex gap-1.5">
                  {q.status === 'pending' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await studioFetch(`/api/congregation/questions/${q.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'approved' }),
                        });
                        refresh();
                      }}
                      className="studio-btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" /> {isAr ? 'موافقة' : 'Approve'}
                    </button>
                  )}
                  {(q.status === 'approved' || q.status === 'answered') && (
                    <button
                      type="button"
                      onClick={async () => {
                        await studioFetch(`/api/congregation/questions/${q.id}/present`, { method: 'POST' });
                        refresh();
                      }}
                      className="studio-btn-primary px-2 py-1 rounded-lg cursor-pointer"
                    >
                      {isAr ? 'عرض' : 'Present'}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {questions.length === 0 && (
              <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'لا توجد أسئلة بعد.' : 'No questions yet.'}</p>
            )}
          </div>
        </div>

        {/* Scripture Quiz */}
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'المسابقة الكتابية' : 'Scripture Quizzes'}</span>
          </h3>
          <form onSubmit={handleCreateQuiz} className="space-y-2">
            <input
              value={quizPrompt}
              onChange={(e) => setQuizPrompt(e.target.value)}
              placeholder={isAr ? 'السؤال...' : 'Quiz prompt...'}
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            <input
              value={quizOpts}
              onChange={(e) => setQuizOpts(e.target.value)}
              placeholder={isAr ? 'الخيارات مفصولة بفاصلة' : 'Options (comma-separated)'}
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={quizCorrect}
                onChange={(e) => setQuizCorrect(Number(e.target.value) || 0)}
                placeholder="Index"
                className="w-20 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5 text-xs"
              />
              <input
                value={quizRef}
                onChange={(e) => setQuizRef(e.target.value)}
                placeholder={isAr ? 'الشاهد (مثلاً: يوحنا 3:16)' : 'Reference (e.g. John 3:16)'}
                className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
              />
              <button type="submit" className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
                {isAr ? 'إضافة' : 'Add'}
              </button>
            </div>
          </form>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {quizzes.map((z) => (
              <div key={z.id} className="studio-well rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  {z.prompt} <span className="text-[10px] text-[var(--accent-ink)]">({z.status})</span>
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await studioFetch(`/api/congregation/quizzes/${z.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'active' }),
                      });
                      refresh();
                    }}
                    className="studio-btn-secondary px-2 py-1 rounded-lg cursor-pointer"
                  >
                    {isAr ? 'تفعيل' : 'Launch'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await studioFetch(`/api/congregation/quizzes/${z.id}/present`, { method: 'POST' });
                      refresh();
                    }}
                    className="studio-btn-primary px-2 py-1 rounded-lg cursor-pointer"
                  >
                    {isAr ? 'كشف' : 'Reveal'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
