/**
 * NotebookLMApp — 暗色液态玻璃风格 Notebook LM 独立页面
 *
 * 功能：
 * - 创建/重命名/删除笔记本
 * - 创建/编辑/删除笔记
 * - 全文搜索 (FTS)
 * - 笔记标签、来源指示
 * - 统计信息
 */
import { useState, useEffect, useCallback } from 'react';
import { ipc, getIpcError } from './lib/ipc';
import { useErrorToast } from './hooks/useErrorToast';
import { LiquidGlassSVG } from './components/LiquidGlassSVG';

// Helper: 检查 IPC 返回是否为错误对象（部分笔记本 IPC 返回 boolean）
function isErrorResult(result: unknown): result is { error: string } {
  return typeof result === 'object' && result !== null && 'error' in result;
}

// ── Types ──

type Notebook = {
  id?: number;
  name: string;
  description: string;
  created_at?: string;
  updated_at?: string;
};

type Note = {
  id?: number;
  notebook_id: number;
  title: string;
  content: string;
  tags: string;
  source: string;
  created_at?: string;
  updated_at?: string;
};

type NotebookStats = {
  totalNotebooks: number;
  totalNotes: number;
  dbSizeKB: number;
};

// ── Shared styles ──

const inputClass = 'squircle w-full px-4 py-3 text-[13px] text-white placeholder-white/20 outline-none rounded-md';
const inputStyle: React.CSSProperties = {
  userSelect: 'text',
  cursor: 'text',
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.08)',
};

const textareaStyle: React.CSSProperties = {
  ...inputStyle,
  resize: 'vertical' as const,
  minHeight: 120,
};

// ── Main App ──

export function NotebookLMApp() {
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [selectedNotebookId, setSelectedNotebookId] = useState<number | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Note[] | null>(null);
  const [stats, setStats] = useState<NotebookStats | null>(null);
  const [editingNote, setEditingNote] = useState<Partial<Note> | null>(null);
  const [creatingNotebook, setCreatingNotebook] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [newNotebookDesc, setNewNotebookDesc] = useState('');
  const [renamingNotebookId, setRenamingNotebookId] = useState<number | null>(null);
  const [renameName, setRenameName] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { showError, toast } = useErrorToast();

  // 加载笔记本列表
  const loadNotebooks = useCallback(async () => {
    try {
      const list = await ipc.getNotebooks();
      if (list && 'error' in list) { showError('加载笔记本失败：' + (getIpcError(list) ?? '未知错误')); }
      else setNotebooks(list || []);
    } catch (err: unknown) {
      setNotebooks([]);
      showError('加载笔记本失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  // 加载统计
  const loadStats = useCallback(async () => {
    try {
      const s = await ipc.getNotebookStats();
      if (s && 'error' in s) { showError('加载统计失败：' + (getIpcError(s) ?? '未知错误')); }
      else setStats(s);
    } catch (err: unknown) {
      setStats(null);
      showError('加载统计失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [showError]);

  useEffect(() => {
    loadNotebooks();
    loadStats();
  }, [loadNotebooks, loadStats]);

  // 选择笔记本后加载笔记
  useEffect(() => {
    if (selectedNotebookId === null) {
      setNotes([]);
      setSelectedNoteId(null);
      setEditingNote(null);
      return;
    }
    ipc.getNotes(selectedNotebookId).then(list => {
      if (list && 'error' in list) { showError('加载笔记失败：' + (getIpcError(list) ?? '未知错误')); }
      else {
        setNotes(list || []);
        setSelectedNoteId(null);
        setEditingNote(null);
      }
    }).catch((err: unknown) => {
      setNotes([]);
      showError('加载笔记失败：' + (err instanceof Error ? err.message : String(err)));
    });
  }, [selectedNotebookId, showError]);

  // ── Notebook CRUD ──

  const handleCreateNotebook = useCallback(async () => {
    if (!newNotebookName.trim()) return;
    setCreating(true);
    try {
      const result = await ipc.createNotebook(newNotebookName.trim(), newNotebookDesc.trim());
      if (isErrorResult(result)) { showError('创建笔记本失败：' + result.error); }
      else {
        setCreatingNotebook(false);
        setNewNotebookName('');
        setNewNotebookDesc('');
        loadNotebooks();
        loadStats();
      }
    } catch (err: unknown) {
      showError('创建笔记本失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setCreating(false);
    }
  }, [newNotebookName, newNotebookDesc, loadNotebooks, loadStats, showError]);

  const handleRenameNotebook = useCallback(async (id: number) => {
    if (!renameName.trim()) return;
    const nb = notebooks.find(n => n.id === id);
    try {
      const result = await ipc.updateNotebook(id, renameName.trim(), nb?.description || '');
      if (isErrorResult(result)) { showError('更新笔记本失败：' + result.error); }
      else {
        setRenamingNotebookId(null);
        setRenameName('');
        loadNotebooks();
      }
    } catch (err: unknown) {
      showError('更新笔记本失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [renameName, notebooks, loadNotebooks, showError]);

  const handleDeleteNotebook = useCallback(async (id: number) => {
    setDeleting(true);
    try {
      const result = await ipc.deleteNotebook(id);
      if (isErrorResult(result)) { showError('删除笔记本失败：' + result.error); }
      else {
        if (selectedNotebookId === id) {
          setSelectedNotebookId(null);
        }
        loadNotebooks();
        loadStats();
      }
    } catch (err: unknown) {
      showError('删除笔记本失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDeleting(false);
    }
  }, [selectedNotebookId, loadNotebooks, loadStats, showError]);

  // ── Note CRUD ──

  const handleCreateNote = useCallback(async () => {
    if (selectedNotebookId === null) return;
    setCreating(true);
    try {
      const result = await ipc.createNote(selectedNotebookId, '新笔记', '', '', '');
      if (isErrorResult(result)) { showError('创建笔记失败：' + result.error); }
      else {
        const list = await ipc.getNotes(selectedNotebookId);
        setNotes(list || []);
        loadStats();
        // 选中新创建的笔记
        if (list && list.length > 0) {
          const newest = list[list.length - 1];
          setSelectedNoteId(newest.id ?? null);
          setEditingNote({
            id: newest.id,
            title: newest.title,
            content: newest.content,
            tags: newest.tags,
            source: newest.source,
          });
        }
      }
    } catch (err: unknown) {
      showError('创建笔记失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setCreating(false);
    }
  }, [selectedNotebookId, loadStats, showError]);

  const handleSaveNote = useCallback(async () => {
    if (!editingNote || !editingNote.id) return;
    try {
      const result = await ipc.updateNote(
        editingNote.id,
        editingNote.title || '',
        editingNote.content || '',
        editingNote.tags || '',
      );
      if (isErrorResult(result)) { showError('更新笔记失败：' + result.error); }
      else {
        setEditingNote(null);
        if (selectedNotebookId !== null) {
          const list = await ipc.getNotes(selectedNotebookId);
          setNotes(list || []);
        }
      }
    } catch (err: unknown) {
      showError('更新笔记失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [editingNote, selectedNotebookId, showError]);

  const handleDeleteNote = useCallback(async (id: number) => {
    setDeleting(true);
    try {
      const result = await ipc.deleteNote(id);
      if (isErrorResult(result)) { showError('删除笔记失败：' + result.error); }
      else {
        if (selectedNoteId === id) {
          setSelectedNoteId(null);
          setEditingNote(null);
        }
        if (selectedNotebookId !== null) {
          const list = await ipc.getNotes(selectedNotebookId);
          setNotes(list || []);
        }
        loadStats();
      }
    } catch (err: unknown) {
      showError('删除笔记失败：' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setDeleting(false);
    }
  }, [selectedNoteId, selectedNotebookId, loadStats, showError]);

  // ── Search ──

  const handleSearch = useCallback(async () => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const results = await ipc.searchAllNotes(searchQuery.trim(), 50);
      if (isErrorResult(results)) { showError('搜索失败：' + results.error); }
      else setSearchResults(results || []);
    } catch (err: unknown) {
      setSearchResults([]);
      showError('搜索失败：' + (err instanceof Error ? err.message : String(err)));
    }
  }, [searchQuery, showError]);

  const selectedNotebook = notebooks.find(n => n.id === selectedNotebookId);
  const selectedNote = notes.find(n => n.id === selectedNoteId);

  return (
    <div
      className="w-full h-screen overflow-hidden flex"
      style={{
        background: 'linear-gradient(180deg, #0e0e12 0%, #0a0a0e 50%, #0e0e12 100%)',
        color: 'white',
      }}
    >
      <LiquidGlassSVG />
      {/* ── Left Panel: Notebook List ── */}
      <div
        className="w-56 flex-shrink-0 flex flex-col border-r"
        style={{
          borderRight: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        {/* Header */}
        <div className="px-4 py-5 flex items-center gap-3">
          <div
            className="rounded-full overflow-hidden flex-shrink-0"
            style={{
              width: 36, height: 36,
              boxShadow: '0 0 12px rgba(255,255,255,0.2), 0 2px 6px rgba(0,0,0,0.3)',
              border: '1px solid rgba(255,255,255,0.25)',
            }}
          >
            <img src="/mimi.jpg" alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[14px] font-bold text-white/90 truncate">Notebook LM</h1>
            <p className="text-[10px] text-white/30">本地知识库 · AI 增强搜索</p>
          </div>
        </div>

        {/* Search */}
        <div className="px-3 mb-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
              placeholder="搜索笔记..."
              className={inputClass}
              style={{ ...inputStyle, fontSize: 12, padding: '6px 10px' }}
            />
            <button
              onClick={handleSearch}
              className="squircle px-2 py-1 text-[11px] font-medium whitespace-nowrap rounded-md transition-colors flex-shrink-0"
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.08)',
                color: 'rgba(255,255,255,0.6)',
              }}
            >
              🔍
            </button>
          </div>
          {searchQuery && searchResults !== null && (
            <button
              onClick={() => { setSearchResults(null); setSearchQuery(''); }}
              className="text-[10px] text-white/30 mt-1 hover:text-white/50 transition-colors"
            >
              清除搜索 ({searchResults.length} 条结果)
            </button>
          )}
        </div>

        {/* Notebook list */}
        <div className="flex-1 overflow-y-auto px-2">
          <div className="flex items-center justify-between px-2 mb-1">
            <span className="text-[10px] font-semibold tracking-widest uppercase text-white/30">笔记本</span>
            <button
              onClick={() => setCreatingNotebook(true)}
              className="text-[11px] text-white/30 hover:text-white/60 transition-colors"
              title="新建笔记本"
            >
              +
            </button>
          </div>

          {/* Create notebook inline form */}
          {creatingNotebook && (
            <div
              className="rounded-md p-2 mb-1.5"
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.15)',
              }}
            >
              <input
                type="text"
                value={newNotebookName}
                onChange={e => setNewNotebookName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCreateNotebook()}
                placeholder="笔记本名称"
                className={inputClass}
                style={{ ...inputStyle, fontSize: 11, padding: '4px 8px', marginBottom: 4 }}
                autoFocus
              />
              <input
                type="text"
                value={newNotebookDesc}
                onChange={e => setNewNotebookDesc(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCreateNotebook()}
                placeholder="描述 (可选)"
                className={inputClass}
                style={{ ...inputStyle, fontSize: 11, padding: '4px 8px', marginBottom: 4 }}
              />
              <div className="flex gap-1.5">
                <button
                  onClick={handleCreateNotebook}
                  disabled={creating}
                  className="text-[10px] px-2 py-1 rounded transition-colors"
                  style={{ background: 'rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.8)', opacity: creating ? 0.5 : 1 }}
                >
                  创建
                </button>
                <button
                  onClick={() => { setCreatingNotebook(false); setNewNotebookName(''); setNewNotebookDesc(''); }}
                  className="text-[10px] px-2 py-1 rounded text-white/30 hover:text-white/50 transition-colors"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {notebooks.filter(nb => nb.id != null).map(nb => {
            const nbId = nb.id!;
            return (
            <div key={nbId}>
              {renamingNotebookId === nbId ? (
                <div
                  className="rounded-md p-2 mb-0.5"
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.15)',
                  }}
                >
                  <input
                    type="text"
                    value={renameName}
                    onChange={e => setRenameName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleRenameNotebook(nbId)}
                    className={inputClass}
                    style={{ ...inputStyle, fontSize: 11, padding: '4px 8px', marginBottom: 4 }}
                    autoFocus
                  />
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => handleRenameNotebook(nbId)}
                      className="text-[10px] px-2 py-1 rounded"
                      style={{ background: 'rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.8)' }}
                    >
                      保存
                    </button>
                    <button
                      onClick={() => { setRenamingNotebookId(null); setRenameName(''); }}
                      className="text-[10px] px-2 py-1 rounded text-white/30"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => { setSelectedNotebookId(nbId); setSearchResults(null); }}
                  className="group rounded-md px-3 py-2 mb-0.5 cursor-pointer transition-colors"
                  style={{
                    background: selectedNotebookId === nbId ? 'rgba(255,255,255,0.1)' : 'transparent',
                    border: selectedNotebookId === nbId ? '1px solid rgba(255,255,255,0.2)' : '1px solid transparent',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[12px] font-medium truncate"
                      style={{ color: selectedNotebookId === nbId ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.6)' }}
                    >
                      📓 {nb.name}
                    </span>
                    <div className="hidden group-hover:flex items-center gap-1">
                      <button
                        onClick={e => { e.stopPropagation(); setRenamingNotebookId(nbId); setRenameName(nb.name); }}
                        className="text-[10px] text-white/20 hover:text-white/50 transition-colors"
                        title="重命名"
                      >
                        ✏️
                      </button>
                      <button
                        onClick={e => { e.stopPropagation(); handleDeleteNotebook(nbId); }}
                        disabled={deleting}
                        className="text-[10px] text-white/20 hover:text-white/70 transition-colors"
                        style={{ opacity: deleting ? 0.5 : 1 }}
                        title="删除"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                  {nb.description && (
                    <p className="text-[10px] text-white/20 mt-0.5 truncate">{nb.description}</p>
                  )}
                </div>
              )}
            </div>
            );
          })}

          {notebooks.length === 0 && !creatingNotebook && (
            <div className="text-[11px] text-white/20 px-3 py-4 text-center">
              暂无笔记本，点击 + 创建
            </div>
          )}
        </div>

        {/* Stats */}
        {stats && (
          <div
            className="px-4 py-3 text-[10px] text-white/20 border-t"
            style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}
          >
            {stats.totalNotebooks} 个笔记本 · {stats.totalNotes} 条笔记 · {stats.dbSizeKB} KB
          </div>
        )}
      </div>

      {/* ── Right Panel ── */}
      <div className="flex-1 flex flex-col min-w-0">
        {searchResults !== null ? (
          /* ── Search Results ── */
          <div className="flex-1 overflow-y-auto p-6">
            <h2 className="text-[13px] font-semibold text-white/60 mb-4">
              搜索结果: "{searchQuery}" ({searchResults.length} 条)
            </h2>
            {searchResults.length === 0 ? (
              <div className="text-[12px] text-white/30">未找到匹配的笔记</div>
            ) : (
              <div className="flex flex-col gap-2">
                {searchResults.map((note, idx) => (
                  <div
                    key={note.id ?? idx}
                    className="rounded-lg p-3 cursor-pointer transition-colors"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                    onClick={() => {
                      setSelectedNotebookId(note.notebook_id);
                      setSelectedNoteId(note.id ?? null);
                      setEditingNote({
                        id: note.id,
                        title: note.title,
                        content: note.content,
                        tags: note.tags,
                        source: note.source,
                      });
                      setSearchResults(null);
                    }}
                  >
                    <div className="text-[13px] text-white/80 font-medium">{note.title || '无标题'}</div>
                    <p className="text-[11px] text-white/30 mt-1 line-clamp-2">{note.content}</p>
                    {note.tags && (
                      <div className="flex gap-1 mt-1.5">
                        {note.tags.split(',').map((tag, i) => (
                          <span
                            key={i}
                            className="text-[9px] px-1.5 py-0.5 rounded"
                            style={{
                              background: 'rgba(255,255,255,0.08)',
                              border: '1px solid rgba(255,255,255,0.12)',
                              color: 'rgba(255,255,255,0.6)',
                            }}
                          >
                            {tag.trim()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : selectedNotebookId === null ? (
          /* ── No notebook selected ── */
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="text-3xl mb-3">📓</div>
              <div className="text-[14px] text-white/30">选择一个笔记本开始</div>
              <div className="text-[11px] text-white/15 mt-1">或使用左侧搜索栏搜索笔记</div>
            </div>
          </div>
        ) : (
          <>
            {/* ── Notes List (top) ── */}
            <div
              className="border-b px-4 py-3"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
            >
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-white/80">
                    {selectedNotebook?.name || '笔记本'}
                  </h2>
                  {selectedNotebook?.description && (
                    <p className="text-[10px] text-white/25 mt-0.5">{selectedNotebook.description}</p>
                  )}
                </div>
                <button
                  onClick={handleCreateNote}
                  disabled={creating}
                  className="squircle px-3 py-1.5 text-[11px] font-medium rounded-md transition-colors"
                  style={{
                    background: 'rgba(255,255,255,0.1)',
                    border: '1px solid rgba(255,255,255,0.2)',
                    color: 'rgba(255,255,255,0.8)',
                    opacity: creating ? 0.5 : 1,
                  }}
                >
                  + 新笔记
                </button>
              </div>

              {notes.length === 0 ? (
                <div className="text-[11px] text-white/20 py-2">暂无笔记，点击"新笔记"创建</div>
              ) : (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {notes.map((note, idx) => (
                    <div
                    key={note.id ?? idx}
                    onClick={() => {
                        setSelectedNoteId(note.id ?? null);
                        setEditingNote(null);
                      }}
                      className="flex-shrink-0 rounded-md px-3 py-2 cursor-pointer transition-colors"
                      style={{
                        background: selectedNoteId === note.id ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)',
                        border: selectedNoteId === note.id
                          ? '1px solid rgba(255,255,255,0.2)'
                          : '1px solid rgba(255,255,255,0.06)',
                        minWidth: 120,
                        maxWidth: 180,
                      }}
                    >
                      <div
                        className="text-[12px] font-medium truncate"
                        style={{ color: selectedNoteId === note.id ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.6)' }}
                      >
                        {note.title || '无标题'}
                      </div>
                      <p className="text-[10px] text-white/20 mt-0.5 truncate">
                        {note.content ? note.content.substring(0, 40) : '空笔记'}
                      </p>
                      {note.source && (
                        <span className="text-[9px] text-white/15 mt-0.5 block truncate">📎 {note.source}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── Note Editor (bottom) ── */}
            <div className="flex-1 overflow-y-auto p-4">
              {selectedNoteId === null ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-[12px] text-white/20">选择一条笔记查看或编辑</div>
                </div>
              ) : editingNote ? (
                /* ── Editing Mode ── */
                <div className="flex flex-col gap-3 max-w-2xl">
                  <div>
                    <label className="block text-[11px] text-white/40 font-medium mb-1">标题</label>
                    <input
                      type="text"
                      value={editingNote.title || ''}
                      onChange={e => setEditingNote(prev => prev ? { ...prev, title: e.target.value } : null)}
                      className={inputClass}
                      style={inputStyle}
                      placeholder="笔记标题"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-white/40 font-medium mb-1">内容</label>
                    <textarea
                      value={editingNote.content || ''}
                      onChange={e => setEditingNote(prev => prev ? { ...prev, content: e.target.value } : null)}
                      className={inputClass}
                      style={textareaStyle}
                      placeholder="笔记内容..."
                    />
                  </div>
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <label className="block text-[11px] text-white/40 font-medium mb-1">标签 (逗号分隔)</label>
                      <input
                        type="text"
                        value={editingNote.tags || ''}
                        onChange={e => setEditingNote(prev => prev ? { ...prev, tags: e.target.value } : null)}
                        className={inputClass}
                        style={inputStyle}
                        placeholder="标签1, 标签2, ..."
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-[11px] text-white/40 font-medium mb-1">来源</label>
                      <input
                        type="text"
                        value={editingNote.source || ''}
                        onChange={e => setEditingNote(prev => prev ? { ...prev, source: e.target.value } : null)}
                        className={inputClass}
                        style={inputStyle}
                        placeholder="来源 (可选)"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleSaveNote}
                      className="squircle px-4 py-2 text-[12px] font-medium rounded-md transition-colors"
                      style={{
                        background: 'rgba(255,255,255,0.15)',
                        border: '1px solid rgba(255,255,255,0.25)',
                        color: 'rgba(255,255,255,0.9)',
                      }}
                    >
                      保存
                    </button>
                    <button
                      onClick={() => setEditingNote(null)}
                      className="squircle px-4 py-2 text-[12px] font-medium rounded-md transition-colors text-white/30 hover:text-white/50"
                    >
                      取消
                    </button>
                    <div className="flex-1" />
                    <button
                      onClick={() => { if (selectedNoteId) handleDeleteNote(selectedNoteId); }}
                      disabled={deleting}
                      className="squircle px-3 py-2 text-[11px] font-medium rounded-md transition-colors"
                      style={{
                        background: 'rgba(255,255,255,0.08)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: 'rgba(255,255,255,0.7)',
                        opacity: deleting ? 0.5 : 1,
                      }}
                    >
                      删除笔记
                    </button>
                  </div>
                </div>
              ) : (
                /* ── View Mode ── */
                <div className="max-w-2xl">
                  <div className="flex items-start justify-between mb-3">
                    <h2 className="text-[16px] font-semibold text-white/90">
                      {selectedNote?.title || '无标题'}
                    </h2>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          if (selectedNote) {
                            setEditingNote({
                              id: selectedNote.id,
                              title: selectedNote.title,
                              content: selectedNote.content,
                              tags: selectedNote.tags,
                              source: selectedNote.source,
                            });
                          }
                        }}
                        className="squircle px-3 py-1.5 text-[11px] font-medium rounded-md transition-colors"
                        style={{
                          background: 'rgba(255,255,255,0.08)',
                          border: '1px solid rgba(255,255,255,0.15)',
                          color: 'rgba(255,255,255,0.7)',
                        }}
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => { if (selectedNoteId) handleDeleteNote(selectedNoteId); }}
                        disabled={deleting}
                        className="squircle px-3 py-1.5 text-[11px] font-medium rounded-md transition-colors"
                        style={{
                          background: 'rgba(248,113,113,0.06)',
                          border: '1px solid rgba(248,113,113,0.12)',
                          color: 'rgba(248,113,113,0.5)',
                          opacity: deleting ? 0.5 : 1,
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  {/* Tags */}
                  {selectedNote?.tags && (
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {selectedNote.tags.split(',').map((tag, i) => (
                        <span
                          key={i}
                          className="text-[10px] px-2 py-0.5 rounded"
                          style={{
                            background: 'rgba(255,255,255,0.08)',
                            border: '1px solid rgba(255,255,255,0.12)',
                            color: 'rgba(255,255,255,0.6)',
                          }}
                        >
                          {tag.trim()}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Source */}
                  {selectedNote?.source && (
                    <div className="text-[11px] text-white/25 mb-3">
                      📎 来源: {selectedNote.source}
                    </div>
                  )}

                  {/* Content */}
                  <div className="text-[13px] text-white/60 whitespace-pre-wrap leading-relaxed">
                    {selectedNote?.content || '（空笔记）'}
                  </div>

                  {/* Meta */}
                  <div className="mt-6 text-[10px] text-white/15">
                    创建于 {selectedNote?.created_at || ''} · 更新于 {selectedNote?.updated_at || ''}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {toast}
    </div>
  );
}
