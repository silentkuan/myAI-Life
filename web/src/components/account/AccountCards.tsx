import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Loader2, Plug, Trash2, UserPlus } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { auth } from '../../firebaseConfig';
import { accountService, Connection, Member } from '../../services/accountService';
import { Card, tr } from '../health/healthUi';
import Mai from '../Mai';

const smallBtn = 'px-3 py-2 rounded-xl text-sm font-semibold border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap';
const day = (iso: string) => new Date(iso).toLocaleDateString();

const CopyBox: React.FC<{ value: string }> = ({ value }) => {
  const { language } = useAppContext();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the text can still be selected by hand */ }
  };
  return (
    <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl p-1.5 pl-3">
      <code className="flex-1 min-w-0 break-all text-sm text-gray-800 select-all">{value}</code>
      <button onClick={copy} className={smallBtn}>{copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}{copied ? tr(language, '已复制', 'Copied') : tr(language, '复制', 'Copy')}</button>
    </div>
  );
};

export const ConnectAiCard: React.FC = () => {
  const { language, account, showNotification } = useAppContext();
  const [list, setList] = useState<Connection[] | null>(null);
  const [ending, setEnding] = useState('');
  const load = () => accountService.connections().then(setList).catch(() => setList(null));
  useEffect(() => { void load(); }, []);
  if (!account?.mcpUrl) return null;

  const end = async (id: string) => {
    setEnding(id);
    try { await accountService.revoke(id); await load(); }
    catch { showNotification('error', tr(language, '断开失败，请再试一次', 'Could not disconnect. Please try again')); }
    finally { setEnding(''); }
  };

  return (
    <Card title={tr(language, '连接你的 AI', 'Connect your AI')} icon={<Plug size={20} className="text-violet-500" />}>
      <div className="flex gap-4 items-start">
        <div className="flex-1 min-w-0 space-y-3">
          <p className="text-sm text-gray-600 leading-relaxed">{tr(language, '在 Claude 或 ChatGPT 的设置里新增一个自定义连接器，贴上这个网址，登录后按「允许」。', 'In the settings of Claude or ChatGPT, add a custom connector with this address, sign in and press Allow.')}</p>
          <CopyBox value={account.mcpUrl} />
        </div>
        <Mai pose="plug" size={84} className="hidden sm:block shrink-0" />
      </div>
      {list && (
        <div className="mt-4">
          <div className="text-sm font-semibold text-gray-700 mb-1">{tr(language, '已连接', 'Connected')}</div>
          {list.length === 0 && <p className="text-sm text-gray-500">{tr(language, '还没有 AI 连接。', 'No AI connected yet.')}</p>}
          <ul className="divide-y divide-gray-100">
            {list.map(c => (
              <li key={c.id} className="flex items-center gap-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-gray-800 truncate">{c.name}</div>
                  <div className="text-xs text-gray-500">{c.host === 'this-computer' ? tr(language, '电脑上的程序', 'Program on a computer') : c.host} · {tr(language, '最近使用', 'Last used')} {c.lastUsedAt ? day(c.lastUsedAt) : '—'}</div>
                </div>
                <button onClick={() => end(c.id)} disabled={!!ending} className={smallBtn}>{ending === c.id && <Loader2 size={14} className="animate-spin" />}{tr(language, '断开', 'Disconnect')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
};

export const InvitesCard: React.FC = () => {
  const { language, account, showNotification } = useAppContext();
  const [members, setMembers] = useState<Member[]>([]);
  const [note, setNote] = useState('');
  const [invite, setInvite] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = account?.owner === true;
  const load = () => accountService.members().then(setMembers).catch(() => setMembers([]));
  useEffect(() => { if (owner) void load(); }, [owner]);
  if (!owner) return null;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); } catch { showNotification('error', tr(language, '没有成功，请再试一次', 'That did not work. Please try again')); } finally { setBusy(false); }
  };

  return (
    <Card title={tr(language, '邀请朋友', 'Invite people')} icon={<UserPlus size={20} className="text-emerald-500" />}>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void run(async () => { setInvite(await accountService.createInvite(note.trim())); setNote(''); }); }}>
        <input value={note} onChange={e => setNote(e.target.value)} maxLength={100} aria-label={tr(language, '备注', 'Note')} placeholder={tr(language, '给谁的？（选填）', 'Who is it for? (optional)')}
          className="flex-1 min-w-0 border border-gray-300 rounded-xl px-3 py-2 text-sm bg-white text-gray-800 outline-none focus:ring-2 focus:ring-blue-500" />
        <button disabled={busy} className={smallBtn}>{tr(language, '产生邀请码', 'Create code')}</button>
      </form>
      {invite && (
        <div className="mt-3 space-y-1.5">
          <CopyBox value={invite.code} />
          <p className="text-xs text-gray-500">{tr(language, `只能用一次，${day(invite.expiresAt)} 过期。离开这页就看不到了。`, `Works once, until ${day(invite.expiresAt)}. It is not shown again after you leave this page.`)}</p>
        </div>
      )}
      {members.length > 0 && (
        <ul className="mt-4 divide-y divide-gray-100">
          {members.map(m => (
            <li key={m.uid} className="flex items-center gap-3 py-2.5">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-800 truncate">{m.email || m.uid}</div>
                <div className="text-xs text-gray-500">{m.status === 'blocked' ? tr(language, '已停用', 'Blocked') : tr(language, `${day(m.createdAt)} 加入`, `Joined ${day(m.createdAt)}`)}</div>
              </div>
              <button disabled={busy} onClick={() => run(async () => { await accountService.setMemberStatus(m.uid, m.status === 'blocked' ? 'active' : 'blocked'); await load(); })} className={smallBtn}>
                {m.status === 'blocked' ? tr(language, '恢复', 'Restore') : tr(language, '停用', 'Block')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

export const MyDataCard: React.FC = () => {
  const { language, account, user, logout, showNotification } = useAppContext();
  const [busy, setBusy] = useState<'' | 'export' | 'delete'>('');
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  if (!account?.member) return null;

  const download = async () => {
    setBusy('export');
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await accountService.exportData(), null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `myAI-Life-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      showNotification('error', tr(language, '下载失败，请再试一次', 'Download failed. Please try again'));
    } finally { setBusy(''); }
  };

  const remove = async () => {
    setBusy('delete');
    try {
      await accountService.deleteAccount();
      localStorage.clear();
      // Firebase only deletes a login that signed in recently; without one the empty login stays and opens nothing
      try { await auth.currentUser?.delete(); } catch { await logout(); }
      window.location.reload();
    } catch {
      showNotification('error', tr(language, '删除失败，请再试一次', 'Could not delete. Please try again'));
      setBusy('');
    }
  };

  return (
    <Card title={tr(language, '我的数据', 'My data')} icon={<Download size={20} className="text-blue-500" />}>
      <div className="flex flex-wrap gap-2">
        <button onClick={download} disabled={!!busy} className={smallBtn}>{busy === 'export' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}{tr(language, '下载全部（JSON）', 'Download everything (JSON)')}</button>
        {!account.owner && !confirming && <button onClick={() => setConfirming(true)} className={`${smallBtn} !text-red-600`}><Trash2 size={15} />{tr(language, '删除账号', 'Delete account')}</button>}
      </div>
      <p className="text-xs text-gray-500 mt-2">{tr(language, '下载的文件没有加密，请收好。', 'The file is not encrypted, so keep it somewhere safe.')}</p>
      {confirming && (
        <div className="mt-4 bg-red-50 border border-red-200 rounded-2xl p-4 space-y-3">
          <p className="text-sm text-red-700">{tr(language, `会永久删除 ${user?.email ?? ''} 的所有记录和 AI 连接，无法恢复。请输入 DELETE 确认。`, `This permanently deletes all records and AI connections of ${user?.email ?? ''}. Type DELETE to confirm.`)}</p>
          <input value={typed} onChange={e => setTyped(e.target.value)} aria-label="DELETE" className="w-full border border-red-300 rounded-xl px-3 py-2 text-sm bg-white text-gray-800" autoComplete="off" />
          <div className="flex gap-2">
            <button onClick={remove} disabled={typed !== 'DELETE' || !!busy} className="px-3 py-2 rounded-xl text-sm font-semibold bg-red-600 text-white disabled:opacity-40 flex items-center gap-1.5">{busy === 'delete' && <Loader2 size={15} className="animate-spin" />}{tr(language, '永久删除', 'Delete for good')}</button>
            <button onClick={() => { setConfirming(false); setTyped(''); }} disabled={!!busy} className={smallBtn}>{tr(language, '取消', 'Cancel')}</button>
          </div>
        </div>
      )}
    </Card>
  );
};
