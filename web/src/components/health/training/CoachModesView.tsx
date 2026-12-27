import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Loader2, Pencil, History, RotateCcw, Save, ChevronRight } from 'lucide-react';
import { Language } from '../../../types';
import type { CoachMode, CoachModeVersion } from '../../../healthTypes';
import { useAppContext } from '../../../AppContext';
import { trainingService } from '../../../services/trainingService';
import ConfirmationModal from '../../ConfirmationModal';
import { Card, tr, EmptyState } from '../healthUi';
import { Sheet } from './trainingUi';

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

/** 教练规则内容：保留原本的换行和编号，手机上好读 */
const Instructions: React.FC<{ text: string }> = ({ text }) => (
  <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap break-words bg-gray-50 rounded-xl p-3 border border-gray-100">{text}</div>
);

const ModeEditor: React.FC<{ mode: CoachMode; language: Language; onClose: () => void; onSaved: (m: CoachMode) => void }> =
  ({ mode, language, onClose, onSaved }) => {
    const { showNotification } = useAppContext();
    const [instructions, setInstructions] = useState(mode.instructions);
    const [description, setDescription] = useState(mode.description ?? '');
    const [triggers, setTriggers] = useState(mode.triggers.join('、'));
    const [isActive, setIsActive] = useState(mode.isActive);
    const [changeNote, setChangeNote] = useState('');
    const [saving, setSaving] = useState(false);
    const dirty = instructions !== mode.instructions || description !== (mode.description ?? '') || triggers !== mode.triggers.join('、') || isActive !== mode.isActive;

    const save = async () => {
      if (!instructions.trim()) return;
      setSaving(true);
      try {
        const saved = await trainingService.saveCoachMode(mode, {
          instructions,
          description: description.trim() || undefined,
          triggers: triggers.split(/[、,，\n]/).map(s => s.trim()).filter(Boolean),
          isActive,
        }, changeNote.trim() || tr(language, '在健康页编辑', 'Edited on the health page'));
        showNotification('success', tr(language, `已存为第 ${saved.version} 版`, `Saved as version ${saved.version}`));
        onSaved(saved);
      } catch (e: any) {
        showNotification('error', e?.message === 'PRIVACY_KEY_REQUIRED'
          ? tr(language, '请先在设置里输入隐私密钥', 'Enter your privacy key in Settings first')
          : tr(language, `保存失败：${e?.message ?? e}`, `Save failed: ${e?.message ?? e}`));
        setSaving(false);
      }
    };

    const input = 'w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-300';
    return (
      <Sheet onClose={onClose} title={tr(language, `编辑 ${mode.name}`, `Edit ${mode.name}`)} footer={
        <button onClick={save} disabled={saving || !dirty || !instructions.trim()} className="w-full py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50">
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {tr(language, `存为第 ${mode.version + 1} 版`, `Save as version ${mode.version + 1}`)}
        </button>
      }>
        <label className="block text-xs font-bold text-gray-500">{tr(language, '规则内容（markdown）', 'Instructions (markdown)')}
          <textarea value={instructions} onChange={e => setInstructions(e.target.value)} rows={14} className={`${input} mt-1 font-mono text-[13px] leading-relaxed`} />
        </label>
        <label className="block text-xs font-bold text-gray-500">{tr(language, '说明', 'Description')}
          <input value={description} onChange={e => setDescription(e.target.value)} className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-bold text-gray-500">{tr(language, '触发说法（用、分隔）', 'Trigger phrases (separate with commas)')}
          <input value={triggers} onChange={e => setTriggers(e.target.value)} className={`${input} mt-1`} />
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} className="w-4 h-4" />{tr(language, '启用', 'Active')}
        </label>
        <label className="block text-xs font-bold text-gray-500">{tr(language, '这次改了什么（会记在历史里）', 'What changed (kept in history)')}
          <input value={changeNote} onChange={e => setChangeNote(e.target.value)} placeholder={tr(language, '例如：组间休息改 90 秒', 'e.g. rest 90s between sets')} className={`${input} mt-1`} />
        </label>
      </Sheet>
    );
  };

const ModeHistory: React.FC<{ mode: CoachMode; language: Language; onClose: () => void; onRolledBack: (m: CoachMode) => void }> =
  ({ mode, language, onClose, onRolledBack }) => {
    const { showNotification } = useAppContext();
    const [versions, setVersions] = useState<CoachModeVersion[] | null>(null);
    const [viewing, setViewing] = useState<CoachModeVersion | null>(null);
    const [confirming, setConfirming] = useState<CoachModeVersion | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => { trainingService.listVersions(mode.id).then(setVersions).catch(() => setVersions([])); }, [mode.id]);

    const rollback = async (v: CoachModeVersion) => {
      setBusy(true);
      try {
        const saved = await trainingService.rollbackCoachMode(mode, v, `回滚到第 ${v.version} 版`);
        showNotification('success', tr(language, `已回滚到第 ${v.version} 版（存为第 ${saved.version} 版）`, `Rolled back to v${v.version} (saved as v${saved.version})`));
        onRolledBack(saved);
      } catch (e: any) {
        showNotification('error', e?.message === 'PRIVACY_KEY_REQUIRED'
          ? tr(language, '请先在设置里输入隐私密钥', 'Enter your privacy key in Settings first')
          : tr(language, `回滚失败：${e?.message ?? e}`, `Rollback failed: ${e?.message ?? e}`));
        setBusy(false);
        setConfirming(null);
      }
    };

    return (
      <Sheet onClose={onClose} title={tr(language, `${mode.name} 的历史版本`, `${mode.name} history`)}>
        {!versions && <div className="flex justify-center py-6"><Loader2 className="animate-spin text-gray-400" /></div>}
        {versions?.length === 0 && <div className="text-sm text-gray-400">{tr(language, '没有历史版本。', 'No history.')}</div>}
        <div className="space-y-2">
          {versions?.map(v => (
            <div key={v.id} className={`rounded-xl border p-3 ${v.version === mode.version ? 'border-blue-200 bg-blue-50/40' : 'border-gray-100'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-gray-800">
                    {tr(language, `第 ${v.version} 版`, `Version ${v.version}`)}
                    {v.version === mode.version && <span className="ml-1.5 text-[10px] font-bold text-blue-600">{tr(language, '目前', 'Current')}</span>}
                  </div>
                  <div className="text-xs text-gray-500 truncate">{fmt(v.updatedAt)}{v.changeNote ? ` · ${v.changeNote}` : ''}</div>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button onClick={() => setViewing(viewing?.id === v.id ? null : v)} className="text-xs font-bold text-gray-600 border border-gray-200 px-2 py-1 rounded-lg">
                    {viewing?.id === v.id ? tr(language, '收起', 'Hide') : tr(language, '查看', 'View')}
                  </button>
                  {v.version !== mode.version && (
                    <button onClick={() => setConfirming(v)} className="text-xs font-bold text-amber-700 border border-amber-200 bg-amber-50 px-2 py-1 rounded-lg flex items-center gap-1">
                      <RotateCcw size={12} />{tr(language, '回滚', 'Restore')}
                    </button>
                  )}
                </div>
              </div>
              {viewing?.id === v.id && <div className="mt-2"><Instructions text={v.instructions} /></div>}
            </div>
          ))}
        </div>
        <ConfirmationModal isOpen={!!confirming} isLoading={busy}
          title={tr(language, '回滚教练模式', 'Restore coach mode')}
          message={confirming ? tr(language, `用第 ${confirming.version} 版的内容存成第 ${mode.version + 1} 版。现有的版本都会保留。`, `Version ${confirming.version} will be saved as version ${mode.version + 1}. No version is deleted.`) : ''}
          confirmLabel={tr(language, '回滚', 'Restore')} cancelLabel={tr(language, '取消', 'Cancel')}
          onConfirm={() => confirming && rollback(confirming)} onCancel={() => setConfirming(null)} />
      </Sheet>
    );
  };

const CoachModesView: React.FC<{ language: Language }> = ({ language }) => {
  const [modes, setModes] = useState<CoachMode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<'edit' | 'history' | null>(null);

  const load = useCallback(() => {
    setError(null);
    trainingService.listCoachModes().then(setModes).catch(e => setError(e?.message ?? String(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const replace = (m: CoachMode) => {
    setModes(list => (list ?? []).map(x => (x.id === m.id ? m : x)));
    setPanel(null);
  };

  if (error) return <Card><div className="text-sm text-red-600">{error}</div></Card>;
  if (!modes) return <div className="flex justify-center py-10"><Loader2 className="animate-spin text-gray-400" /></div>;
  if (!modes.length) {
    return <Card><EmptyState icon={<Bot size={28} />} title={tr(language, '还没有教练模式', 'No coach modes yet')}
      hint={tr(language, 'myai-life-mcp 更新后会自动建立 gym-coach。也可以跟 Claude 说「新增一个教练模式」。', 'myai-life-mcp seeds gym-coach on start. You can also ask Claude to add a coach mode.')} /></Card>;
  }

  const selected = modes.find(m => m.id === selectedId) ?? null;

  return (
    <div className="space-y-3">
      {!selected && modes.map(m => (
        <button key={m.id} onClick={() => setSelectedId(m.id)} className="w-full text-left bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-3 active:bg-gray-50">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0"><Bot size={18} /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-gray-800">{m.name}</span>
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${m.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{m.isActive ? tr(language, '启用', 'Active') : tr(language, '停用', 'Off')}</span>
              <span className="text-[10px] text-gray-400">v{m.version}</span>
            </div>
            {m.description && <div className="text-xs text-gray-500 mt-0.5 line-clamp-2">{m.description}</div>}
            <div className="text-[11px] text-gray-400 mt-0.5">{tr(language, '更新于', 'Updated')} {fmt(m.updatedAt)}</div>
          </div>
          <ChevronRight size={16} className="text-gray-300 shrink-0" />
        </button>
      ))}

      {selected && (
        <Card title={<span>{selected.name} <span className="text-xs text-gray-400 font-normal">v{selected.version}</span></span>} icon={<Bot size={18} className="text-indigo-600" />}
          action={<button onClick={() => setSelectedId(null)} className="text-xs font-bold text-gray-500">{tr(language, '返回', 'Back')}</button>}>
          <div className="space-y-3">
            {selected.description && <p className="text-sm text-gray-600">{selected.description}</p>}
            {selected.triggers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selected.triggers.map(t => <span key={t} className="text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-full px-2 py-0.5">{t}</span>)}
              </div>
            )}
            <Instructions text={selected.instructions} />
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setPanel('edit')} className="py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold flex items-center justify-center gap-1.5"><Pencil size={15} />{tr(language, '编辑', 'Edit')}</button>
              <button onClick={() => setPanel('history')} className="py-2.5 rounded-xl border border-gray-200 text-gray-700 text-sm font-bold flex items-center justify-center gap-1.5"><History size={15} />{tr(language, '历史版本', 'History')}</button>
            </div>
            <p className="text-[11px] text-gray-400">{tr(language, '也可以直接跟 Claude 说要怎么改，它会用 upsert_coach_mode 存成新版本。', 'You can also just tell Claude how to change it — it saves a new version with upsert_coach_mode.')}</p>
          </div>
        </Card>
      )}

      {selected && panel === 'edit' && <ModeEditor mode={selected} language={language} onClose={() => setPanel(null)} onSaved={replace} />}
      {selected && panel === 'history' && <ModeHistory mode={selected} language={language} onClose={() => setPanel(null)} onRolledBack={replace} />}
    </div>
  );
};

export default CoachModesView;
