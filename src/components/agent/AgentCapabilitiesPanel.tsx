import React, { useState } from 'react';
import { BookOpen, Database, Layers, Search, ShieldCheck, Undo2 } from 'lucide-react';
import type {
  AgentActionRegistryEntry,
  UnifiedSearchResponse,
} from '../../shared/agentTypes';
import type { UILanguage } from '../../shared/types';
import type { AgentAuditLogEntry } from '../../agent/localMemoryManager';

interface CapabilitiesSummary {
  offlineReady: boolean;
  engineName: string;
  actionRegistry: AgentActionRegistryEntry[];
  operatorActionRegistry?: AgentActionRegistryEntry[];
  permissionCount: number;
  libraryStats: {
    versesCount: number;
    hymnsCount: number;
    mediaCount: number;
    templatesCount: number;
  };
}

interface AgentCapabilitiesPanelProps {
  lang: UILanguage;
  capabilities: CapabilitiesSummary | null;
  auditLogs: AgentAuditLogEntry[];
  onUndoLast: () => void;
  lastUndoId: string | null;
  onRunQuickCommand: (cmd: string) => void;
}

export const AgentCapabilitiesPanel: React.FC<AgentCapabilitiesPanelProps> = ({
  lang,
  capabilities,
  auditLogs,
  onUndoLast,
  lastUndoId,
  onRunQuickCommand,
}) => {
  const isAr = lang === 'ar';
  const [filter, setFilter] = useState('');

  const allTools =
    capabilities?.operatorActionRegistry ||
    (capabilities?.actionRegistry || []).filter((t) => t.operatorCatalogVisible !== false);
  const tools = allTools.filter((t) => {
    if (!filter.trim()) return true;
    const q = filter.trim().toLowerCase();
    return (
      t.tool.toLowerCase().includes(q) ||
      t.titleAr.toLowerCase().includes(q) ||
      t.titleEn.toLowerCase().includes(q) ||
      t.descriptionAr.toLowerCase().includes(q) ||
      t.descriptionEn.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {capabilities && (
        <div className="p-4 studio-well rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Database className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'مكتبة الكنيسة المحفوظة محلياً' : 'Your Offline Church Library'}</span>
            </div>
            <span className="text-xs font-mono-tabular text-[var(--semantic-success)]">
              {allTools.length} {isAr ? 'مهارة' : 'skills'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs tabular-nums">
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'آيات' : 'Verses'}</div>
              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                {capabilities.libraryStats.versesCount.toLocaleString()}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'ترانيم' : 'Hymns'}</div>
              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                {capabilities.libraryStats.hymnsCount.toLocaleString()}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'وسائط' : 'Media'}</div>
              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                {capabilities.libraryStats.mediaCount.toLocaleString()}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'قوالب' : 'Templates'}</div>
              <div className="font-bold text-[var(--text-primary)] mt-0.5">
                {capabilities.libraryStats.templatesCount.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Searchable Action Directory in Friendly Language */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-[var(--text-primary)]">
            {isAr
              ? `الحاجات اللي أقدر أساعدك فيها (${allTools.length})`
              : `Things I Can Help You With (${allTools.length})`}
          </h4>
          {lastUndoId && (
            <button
              type="button"
              onClick={onUndoLast}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'تراجع' : 'Undo'}</span>
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-3 start-3" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={
              isAr
                ? `دور في ${allTools.length} قدرة... (مثال: ترنيمة، آية، عرض، خطة)`
                : `Search ${allTools.length} capabilities...`
            }
            className="w-full min-h-[40px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-9 pe-3 py-2 text-xs text-[var(--text-primary)]"
          />
        </div>

        <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-2xl bg-[var(--bg-surface-subtle)] max-h-[300px] overflow-y-auto">
          {tools.map((tool) => (
            <div key={tool.tool} className="p-3 flex items-start justify-between gap-2.5 text-xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Layers className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
                  <span className="truncate">{isAr ? tool.titleAr : tool.titleEn}</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {isAr ? tool.descriptionAr : tool.descriptionEn}
                </p>
              </div>
              {tool.supportsUndo ? (
                <span className="text-[11px] font-medium text-[var(--accent-ink)] shrink-0">
                  {isAr ? 'قابل للتراجع' : 'Undoable'}
                </span>
              ) : tool.riskLevel !== 'safe' ? (
                <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0">
                  {isAr ? 'غير قابل للتراجع' : 'Irreversible'}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {/* Quick Try Prompts */}
      <div className="p-3.5 studio-well rounded-2xl space-y-2">
        <div className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
          <span>{isAr ? 'جرّب تطلب مني حاجة زي:' : 'Try asking me:'}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            'جهز عظة عن المحبة',
            'اعمل عرض تقديمي عن الصليب من 4 شرائح',
            'اعمل خطة اجتماع للشباب عن الرجاء',
          ].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onRunQuickCommand(p)}
              className="studio-btn-secondary px-3 py-1.5 text-xs rounded-xl cursor-pointer min-h-[36px]"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Audit Log */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
            <span>{isAr ? 'سجل الإجراءات المنفذة' : 'Completed Actions Log'}</span>
          </span>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            {auditLogs.length}
          </span>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] p-2">
            {isAr ? 'مفيش إجراءات اتنفذت لسه في الجلسة دي.' : 'No actions executed yet in this session.'}
          </p>
        ) : (
          <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
            {auditLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs flex items-center justify-between gap-2"
              >
                <div className="min-w-0 truncate">
                  <span className="font-medium text-[var(--text-primary)]">{log.summary}</span>
                </div>
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] shrink-0">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export type { CapabilitiesSummary, UnifiedSearchResponse };

