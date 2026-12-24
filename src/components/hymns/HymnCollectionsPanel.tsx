import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  FolderHeart,
  MonitorPlay,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { Hymn, HymnCollection, UILanguage } from '../../shared/types';
import { useToast } from '../ui/ToastProvider';

interface HymnCollectionsPanelProps {
  lang: UILanguage;
  allHymns: Hymn[];
  onPresentHymn: (hymn: Hymn, slideIndex?: number) => void;
  onSelectHymn?: (hymn: Hymn) => void;
}

export const HymnCollectionsPanel: React.FC<HymnCollectionsPanelProps> = ({
  lang,
  allHymns,
  onPresentHymn,
  onSelectHymn,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  const [collections, setCollections] = useState<HymnCollection[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [itemSearch, setItemSearch] = useState('');

  // Create form
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit collection inline
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  // Add hymn picker
  const [hymnToAddId, setHymnToAddId] = useState<string>('');

  const hymnMap = useMemo(() => {
    const m = new Map<number, Hymn>();
    allHymns.forEach((h) => m.set(h.id, h));
    return m;
  }, [allHymns]);

  const loadCollections = async (preserveId?: number | null) => {
    setLoading(true);
    try {
      const res = await fetch('/api/hymns/collections');
      if (res.ok) {
        const list = (await res.json()) as HymnCollection[];
        setCollections(list);
        const targetId = preserveId ?? selectedId;
        if (targetId && list.some((c) => c.id === targetId)) {
          setSelectedId(targetId);
        } else if (list.length > 0) {
          setSelectedId(list[0].id);
        } else {
          setSelectedId(null);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCollections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedCollection = useMemo(
    () => collections.find((c) => c.id === selectedId) || null,
    [collections, selectedId]
  );

  const memberHymns = useMemo(() => {
    if (!selectedCollection) return [];
    const list = selectedCollection.hymnIds
      .map((id) => hymnMap.get(id))
      .filter((h): h is Hymn => Boolean(h));
    if (!itemSearch.trim()) return list;
    const q = itemSearch.trim().toLowerCase();
    return list.filter(
      (h) =>
        h.title.toLowerCase().includes(q) ||
        (h.title_en || '').toLowerCase().includes(q) ||
        (h.category || '').toLowerCase().includes(q)
    );
  }, [selectedCollection, hymnMap, itemSearch]);

  const availableToAdd = useMemo(() => {
    const existingIds = new Set(selectedCollection?.hymnIds || []);
    return allHymns.filter((h) => !existingIds.has(h.id));
  }, [allHymns, selectedCollection]);

  useEffect(() => {
    if (availableToAdd.length > 0 && !availableToAdd.some((h) => String(h.id) === hymnToAddId)) {
      setHymnToAddId(String(availableToAdd[0].id));
    } else if (availableToAdd.length === 0) {
      setHymnToAddId('');
    }
  }, [availableToAdd, hymnToAddId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/hymns/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), description: newDesc.trim() }),
      });
      if (res.ok) {
        const created = (await res.json()) as HymnCollection;
        setNewName('');
        setNewDesc('');
        await loadCollections(created.id);
        pushToast(isAr ? 'تم إنشاء المجموعة.' : 'Collection created.', 'success');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCollection || !editName.trim()) return;
    const res = await fetch(`/api/hymns/collections/${selectedCollection.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: editName.trim(), description: editDesc.trim() }),
    });
    if (res.ok) {
      setEditing(false);
      await loadCollections(selectedCollection.id);
      pushToast(isAr ? 'تم تحديث المجموعة.' : 'Collection updated.', 'success');
    }
  };

  const handleDeleteCollection = async (id: number) => {
    const res = await fetch(`/api/hymns/collections/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadCollections(null);
      pushToast(isAr ? 'تم حذف المجموعة.' : 'Collection deleted.', 'info');
    }
  };

  const handleAddHymn = async () => {
    if (!selectedCollection || !hymnToAddId) return;
    const res = await fetch(`/api/hymns/collections/${selectedCollection.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hymnId: Number(hymnToAddId) }),
    });
    if (res.ok) {
      await loadCollections(selectedCollection.id);
      pushToast(isAr ? 'تمت إضافة الترنيمة للمجموعة.' : 'Hymn added to collection.', 'success');
    }
  };

  const handleRemoveHymn = async (hymnId: number) => {
    if (!selectedCollection) return;
    const res = await fetch(`/api/hymns/collections/${selectedCollection.id}/items/${hymnId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await loadCollections(selectedCollection.id);
    }
  };

  const handleMoveHymn = async (index: number, delta: -1 | 1) => {
    if (!selectedCollection) return;
    const ids = [...selectedCollection.hymnIds];
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    const res = await fetch(`/api/hymns/collections/${selectedCollection.id}/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedHymnIds: ids }),
    });
    if (res.ok) {
      await loadCollections(selectedCollection.id);
    }
  };

  const inputClass =
    'w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]';

  return (
    <div data-testid="hymn-collections-panel" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Collections List & Create */}
      <aside className="lg:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex items-center gap-2">
          <FolderHeart className="w-4 h-4 text-[var(--accent-ink)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'مجموعات الترانيم' : 'Hymn Collections'}
          </h3>
        </div>

        <form onSubmit={handleCreate} className="p-3 studio-well rounded-xl space-y-2">
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={isAr ? 'اسم المجموعة الجديدة (مثل: ترانيم الصليب)...' : 'New collection name...'}
            data-testid="new-collection-name"
            className={inputClass}
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder={isAr ? 'وصف قصير (اختياري)' : 'Description (optional)'}
              className={inputClass}
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              data-testid="create-collection-btn"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إنشاء' : 'Create'}</span>
            </button>
          </div>
        </form>

        {loading ? (
          <div className="text-xs text-[var(--text-muted)] py-6 text-center">
            {isAr ? 'جاري التحميل...' : 'Loading collections...'}
          </div>
        ) : collections.length === 0 ? (
          <div className="text-xs text-[var(--text-secondary)] py-6 text-center">
            {isAr ? 'لا توجد مجموعات بعد. أنشئ مجموعتك الأولى أعلاه.' : 'No collections yet. Create one above.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[380px] overflow-y-auto">
            {collections.map((col) => {
              const active = col.id === selectedCollection?.id;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(col.id);
                    setEditing(false);
                  }}
                  data-testid={`collection-card-${col.id}`}
                  className={`w-full text-start p-3 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/50 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold truncate">{col.name}</span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      {col.hymnIds.length} {isAr ? 'ترنيمة' : 'hymns'}
                    </span>
                  </div>
                  {col.description && (
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                      {col.description}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Right: Selected Collection Details */}
      <section className="lg:col-span-7 studio-surface rounded-2xl p-5 space-y-4">
        {!selectedCollection ? (
          <div className="text-sm text-[var(--text-secondary)] py-12 text-center">
            {isAr ? 'اختر مجموعة لعرض وتنظيم ترانيمها.' : 'Select a collection to view and organize its hymns.'}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              {editing ? (
                <form onSubmit={handleSaveEdit} className="flex-1 flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className={`${inputClass} flex-1 min-w-[160px]`}
                  />
                  <input
                    type="text"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder={isAr ? 'الوصف' : 'Description'}
                    className={`${inputClass} flex-1 min-w-[160px]`}
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-xl cursor-pointer"
                  >
                    {isAr ? 'حفظ' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-2.5 py-1.5 text-xs studio-btn-secondary rounded-xl cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <>
                  <div className="min-w-0">
                    <h4 className="text-base font-bold text-[var(--text-primary)]">{selectedCollection.name}</h4>
                    {selectedCollection.description && (
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{selectedCollection.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(selectedCollection.name);
                        setEditDesc(selectedCollection.description || '');
                        setEditing(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs studio-btn-secondary rounded-xl cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تعديل' : 'Rename'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCollection(selectedCollection.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs studio-btn-secondary hover:text-[var(--semantic-danger)] rounded-xl cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حذف' : 'Delete'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Add hymn & search within collection */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="flex gap-2">
                <select
                  value={hymnToAddId}
                  onChange={(e) => setHymnToAddId(e.target.value)}
                  disabled={availableToAdd.length === 0}
                  data-testid="collection-add-hymn-select"
                  className={inputClass}
                >
                  {availableToAdd.length === 0 ? (
                    <option value="">
                      {isAr ? 'جميع الترانيم مضافة بالفعل' : 'All library hymns already included'}
                    </option>
                  ) : (
                    availableToAdd.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.title}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={!hymnToAddId}
                  onClick={handleAddHymn}
                  data-testid="collection-add-hymn-btn"
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إضافة' : 'Add'}</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder={isAr ? 'بحث داخل المجموعة...' : 'Filter inside collection...'}
                  className={`${inputClass} ps-8`}
                />
              </div>
            </div>

            {/* Collection Members */}
            {memberHymns.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-8 text-center">
                {isAr ? 'لا توجد ترانيم في هذه المجموعة بعد.' : 'No hymns in this collection yet.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pe-1">
                {memberHymns.map((h, idx) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-xl studio-well flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectHymn?.(h)}
                      className="flex-1 text-start min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">#{idx + 1}</span>
                        <span className="text-xs font-bold text-[var(--text-primary)] truncate">{h.title}</span>
                        {Boolean(h.is_favorite) && (
                          <Star className="w-3 h-3 text-[var(--semantic-warning)] shrink-0" fill="currentColor" />
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                        {isAr ? 'مقاطع' : 'slides'}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {!itemSearch.trim() && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveHymn(idx, -1)}
                            aria-label="Move up"
                            className="p-1.5 studio-btn-secondary rounded-lg disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === memberHymns.length - 1}
                            onClick={() => handleMoveHymn(idx, 1)}
                            aria-label="Move down"
                            className="p-1.5 studio-btn-secondary rounded-lg disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onPresentHymn(h, 0)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold studio-btn-primary rounded-lg cursor-pointer"
                      >
                        <MonitorPlay className="w-3 h-3" />
                        <span>{isAr ? 'عرض' : 'Present'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveHymn(h.id)}
                        aria-label="Remove from collection"
                        className="p-1.5 studio-btn-secondary hover:text-[var(--semantic-danger)] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
