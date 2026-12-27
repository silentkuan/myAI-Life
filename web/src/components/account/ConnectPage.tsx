import React, { useEffect, useState } from 'react';
import { Check, Loader2, ShieldAlert } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { accountService, AccountApiError, connectRequest } from '../../services/accountService';
import { encryptionService } from '../../services/encryptionService';
import { tr } from '../health/healthUi';
import GateCard, { primaryBtn } from './GateCard';

/** An AI app asks to use this account: say who is asking, then allow or cancel */
const ConnectPage: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const { language, account } = useAppContext();
  const [app, setApp] = useState<{ name: string; host: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'allow' | 'deny'>('');
  const [error, setError] = useState('');

  const explain = (e: unknown) => {
    const kind = e instanceof AccountApiError ? e.code : '';
    if (kind === 'expired' || kind === 'not-found' || kind === 'invalid-argument') return tr(language, '这次连接已过期。请回到你的 AI 再按一次连接。', 'This request has expired. Go back to your AI and connect again.');
    if (kind === 'wrong-key') return tr(language, '这台设备的隐私密钥打不开你的记录。请到设置清除密钥，再输入正确的。', 'The privacy key on this device does not open your records. Clear it in Settings and enter the right one.');
    if (kind === 'weak-key') return tr(language, '隐私密钥太短，连接 AI 至少要 12 个字。', 'Your privacy key is too short. Connecting an AI needs at least 12 characters.');
    return tr(language, '暂时连不上，请再试一次。', 'Could not connect. Please try again.');
  };

  useEffect(() => { accountService.connectInfo(id).then(setApp).catch(e => setError(explain(e))); }, [id]);

  const finish = async (allow: boolean) => {
    if (busy) return;
    setBusy(allow ? 'allow' : 'deny');
    setError('');
    try {
      const { redirect } = allow
        ? await accountService.approve(id, account?.owner ? undefined : encryptionService.getKey() ?? '')
        : await accountService.deny(id);
      connectRequest.clear();
      window.location.replace(redirect);
    } catch (e) {
      setError(explain(e));
      setBusy('');
    }
  };

  const host = app?.host === 'this-computer' ? tr(language, '这台电脑上的程序', 'a program on this computer') : app?.host;
  return (
    <GateCard pose="plug" title={app ? tr(language, `让「${app.name}」连接？`, `Connect “${app.name}”?`) : tr(language, '连接 AI', 'Connect an AI')}
      text={app && <>{tr(language, '允许后会回到 ', 'Afterwards you return to ')}<strong className="text-gray-800 break-all">{host}</strong></>}>
      {!app && !error && <Loader2 className="animate-spin text-blue-600 mx-auto" size={28} />}
      {app && <>
        <ul className="text-left text-sm text-gray-700 space-y-2 mb-4">
          {[tr(language, '看和修改你的收支、股票、银行、健康和提醒记录', 'Read and change your money, stocks, bank, health and reminder records'),
            ...(account?.owner ? [] : [tr(language, '服务器会加密保存你的隐私密钥，AI 要用它读记录；全部断开后就删除', 'The server keeps your privacy key, sealed, so the AI can read your records. It is deleted once every AI is disconnected')]),
            tr(language, '随时可以在「设置」断开', 'Disconnect any time in Settings')].map(line => (
            <li key={line} className="flex gap-2"><Check size={17} className="text-emerald-600 shrink-0 mt-0.5" />{line}</li>
          ))}
        </ul>
        <p className="flex gap-2 text-left text-sm bg-amber-50 text-amber-800 border border-amber-200 rounded-2xl p-3 mb-4">
          <ShieldAlert size={18} className="shrink-0 mt-0.5" />
          {tr(language, '只有刚刚是你自己按了连接才继续。如果是别人发链接给你，请按取消。', 'Continue only if you just started this yourself. If someone sent you this link, cancel.')}
        </p>
      </>}
      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}
      <div className="space-y-2">
        {app && <button onClick={() => finish(true)} disabled={!!busy} className={primaryBtn}>{busy === 'allow' && <Loader2 size={18} className="animate-spin" />}{tr(language, '允许', 'Allow')}</button>}
        <button onClick={() => app ? finish(false) : onClose()} disabled={!!busy} className="w-full py-3 rounded-2xl font-semibold text-gray-600 hover:bg-gray-100">
          {app ? tr(language, '取消', 'Cancel') : tr(language, '打开 myAI-Life', 'Open myAI-Life')}
        </button>
      </div>
    </GateCard>
  );
};

export default ConnectPage;
