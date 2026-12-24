// © 2026 Jonathan. All Rights Reserved.
// Automatic server-issued session permissions view for Live Studio.
// ZERO login screens, PIN inputs, password inputs, or manual role-switching forms.
import React from 'react';
import { Shield, ShieldCheck } from 'lucide-react';
import type {
  BroadcastAuditLog,
  BroadcastPermissionAction,
  BroadcastRoleConfig,
  BroadcastRoleKey,
} from '../../shared/studioTypes';
import type { UILanguage } from '../../shared/types';
import type { StudioActorSession } from '../../utils/studioApi';

interface StudioPermissionsTabProps {
  lang: UILanguage;
  roles: BroadcastRoleConfig[];
  auditLogs: BroadcastAuditLog[];
  activeActor: StudioActorSession;
  onUpdateRolePermissions: (
    roleKey: BroadcastRoleKey,
    patch: { permissions?: Record<BroadcastPermissionAction, boolean> }
  ) => Promise<void>;
}

const PERMISSION_LABELS: Array<{ key: BroadcastPermissionAction; en: string; ar: string }> = [
  { key: 'manage_inputs', en: 'Inputs & Audio Mixer', ar: 'المداخل ومكسر الصوت' },
  { key: 'switch_scenes', en: 'Switch & Edit Scenes', ar: 'تبديل وتعديل المشاهد' },
  { key: 'edit_graphics', en: 'Lower-Third Graphics', ar: 'تحرير الجرافيكس' },
  { key: 'manage_logo', en: 'Live Logo Watermark', ar: 'إدارة الشعار' },
  { key: 'control_broadcast', en: 'Start / Stop Live Stream', ar: 'بدء وإيقاف البث المباشر' },
  { key: 'manage_destinations', en: 'Stream Keys & RTMP', ar: 'وجهات ومفاتيح البث' },
  { key: 'manage_recordings', en: 'Local Recordings', ar: 'التسجيل المحلي' },
  { key: 'manage_permissions', en: 'Manage Role Permissions', ar: 'إدارة صلاحيات الأدوار' },
];

export const StudioPermissionsTab: React.FC<StudioPermissionsTabProps> = ({
  lang,
  roles,
  auditLogs,
  activeActor,
  onUpdateRolePermissions,
}) => {
  const isAr = lang === 'ar';
  const currentRoleCfg = roles.find((r) => r.role_key === activeActor.role);
  const canManagePerms = Boolean(currentRoleCfg?.permissions?.manage_permissions);

  return (
    <div className="space-y-4" data-testid="studio-permissions-tab">
      {/* Automatic Server-Issued Session Status (Read-Only — No Login / No PIN / No Passwords) */}
      <section className="studio-surface rounded-2xl p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'جلسة الاستوديو التلقائية المحمية' : 'Automatic Protected Studio Session'}
            </h3>
          </div>
          <span className="text-[11px] font-mono-tabular px-2.5 py-1 rounded-lg studio-well text-[var(--accent-ink)]">
            {isAr ? 'الدور الصادر من الخادم' : 'Server-Issued Role'}: {activeActor.role}
          </span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'يعمل Churchly بجلسة HttpOnly تلقائية يصدرها الخادم مع حماية CSRF والتحقق من الصلاحيات على الخادم بدون شاشة تسجيل دخول أو رموز PIN أو كلمات مرور.'
            : 'Churchly operates with an automatic server-issued HttpOnly session, CSRF protection, and server-side permission checks — with no login screens, PIN codes, or passwords.'}
        </p>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Role Permissions Matrix */}
        <section className="xl:col-span-7 studio-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'مصفوفة صلاحيات البث والأدوار' : 'Broadcast Role Permissions Matrix'}
              </h3>
            </div>
            {!canManagePerms && (
              <span className="text-[11px] text-[var(--semantic-warning)] font-medium">
                {isAr ? 'للقراءة فقط (يتطلب مدير البث)' : 'Read-only (Requires Director role)'}
              </span>
            )}
          </div>

          <div className="space-y-3">
            {roles.map((role) => (
              <div key={role.role_key} className="rounded-xl studio-well p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? role.display_name_ar : role.display_name}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      role: {role.role_key}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PERMISSION_LABELS.map((perm) => {
                    const checked = Boolean(role.permissions[perm.key]);
                    const lockedDirectorPerm = role.role_key === 'director' && perm.key === 'manage_permissions';
                    return (
                      <label
                        key={perm.key}
                        className={`flex items-center gap-1.5 text-[11px] px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] ${
                          canManagePerms && !lockedDirectorPerm ? 'cursor-pointer' : 'opacity-80'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canManagePerms || lockedDirectorPerm}
                          checked={checked}
                          onChange={(e) =>
                            onUpdateRolePermissions(role.role_key, {
                              permissions: {
                                ...role.permissions,
                                [perm.key]: e.target.checked,
                              },
                            })
                          }
                          className="accent-[var(--accent-primary)]"
                        />
                        <span className="truncate">{isAr ? perm.ar : perm.en}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Studio Audit Logs */}
        <section className="xl:col-span-5 studio-surface rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-hairline)] pb-2.5">
            {isAr ? 'سجل نشاط الاستوديو (Audit Log)' : 'Studio Activity Audit Log'}
          </h3>
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-6">
                {isAr ? 'لا توجد أحداث مسجلة بعد.' : 'No studio audit events logged yet.'}
              </p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="rounded-xl studio-well p-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--accent-ink)]">{log.action}</span>
                    <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                      {log.created_at}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-primary)]">
                    {log.actor_name} ({log.actor_role}) {log.details ? `· ${log.details}` : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
