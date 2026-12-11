// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import { Database, Trash2 } from 'lucide-react';
import type { AgentLocalMemoryState } from '../../agent/localMemoryManager';
import type { UILanguage } from '../../shared/types';

interface MemoryAuditPanelProps {
  lang: UILanguage;
  memory: AgentLocalMemoryState;
  onToggleMemory: (enabled: boolean) => void;
  onClearMemory: () => void;
}

export const MemoryAuditPanel: React.FC<MemoryAuditPanelProps> = ({
  lang,
  memory,
  onToggleMemory,
  onClearMemory,
}) => {
  const isAr = lang === 'ar';

  return (
    <div className="space-y-5" data-testid="agent-v2-memory-panel">
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#D6B56D]" />
            <h3 className="text-sm font-bold text-[#F8F7F2]">
              {isAr ? 'الذاكرة المحلية وسجل التدقيق (IndexedDB)' : 'Local Memory & Audit Logs'}
            </h3>
          </div>
          <p className="text-xs text-[#AAB4C9]">
            {isAr
              ? `يتم التخزين محلياً بالكامل في (${memory.storageBackend}). عدد المحادثات المحفوظة: ${memory.messages.length}، سجل العمليات: ${memory.auditLogs.length}.`
              : `Stored 100% locally in ${memory.storageBackend}. Saved messages: ${memory.messages.length}, audit entries: ${memory.auditLogs.length}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onToggleMemory(!memory.enabled)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
              memory.enabled
                ? 'bg-[#38B982]/15 border-[#38B982]/40 text-[#38B982]'
                : 'bg-[#101A38] border-[rgba(214,181,109,0.2)] text-[#AAB4C9]'
            }`}
          >
            {memory.enabled
              ? isAr
                ? 'حفظ الذاكرة: مُفعّل'
                : 'Memory: Enabled'
              : isAr
              ? 'حفظ الذاكرة: متوقف'
              : 'Memory: Disabled'}
          </button>

          <button
            type="button"
            onClick={onClearMemory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E36B70]/15 border border-[#E36B70]/40 text-[#E36B70] text-xs font-semibold hover:bg-[#E36B70]/25"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'مسح الذاكرة والسجل' : 'Clear All Memory'}</span>
          </button>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[#D6B56D]">
          {isAr ? 'سجل التنفيذ والتدقيق الزمني' : 'Chronological Execution Audit Log'}
        </h4>

        {memory.auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#8994AA] bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.14)]">
            {isAr ? 'لا توجد عمليات مسجلة بعد.' : 'No execution logs recorded yet.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
            {memory.auditLogs.map((entry) => (
              <div
                key={entry.id}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded font-semibold ${
                        entry.status === 'completed'
                          ? 'bg-[#38B982]/15 text-[#38B982]'
                          : entry.status === 'failed' || entry.status === 'cancelled'
                          ? 'bg-[#E36B70]/15 text-[#E36B70]'
                          : 'bg-[#D6B56D]/15 text-[#D6B56D]'
                      }`}
                    >
                      {entry.status}
                    </span>
                    {entry.category && (
                      <span className="text-[10px] font-mono text-[#8994AA]">{entry.category}</span>
                    )}
                    {entry.trigger && (
                      <span className="text-[10px] font-mono text-[#AAB4C9]">[{entry.trigger}]</span>
                    )}
                  </div>
                  <div className="text-[#F8F7F2] truncate">{entry.summary}</div>
                </div>
                <span className="text-[11px] font-mono-tabular text-[#8994AA] shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
