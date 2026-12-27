import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { firebaseService } from '../../services/firebaseService';
import { tr } from '../health/healthUi';
import GateCard, { gateInput, primaryBtn } from './GateCard';

const MIN_NEW_KEY = 12; // the server asks for the same length before an AI can be connected

/** No privacy key on this device: enter the existing one, or create the first one of a new account */
const KeyPage: React.FC = () => {
  const { language, user, account, savePrivacyKey } = useAppContext();
  const t = TRANSLATIONS[language];
  const [mode, setMode] = useState<'checking' | 'enter' | 'create' | 'offline'>('checking');
  const [key, setKey] = useState('');
  const [again, setAgain] = useState('');
  const [noted, setNoted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const look = async () => {
    if (!user) return;
    setMode('checking');
    try {
      const hasRecords = account?.connected || (await firebaseService.checkPrivacyKey(user.uid, '')) !== 'no_data';
      setMode(hasRecords ? 'enter' : 'create');
    } catch {
      setMode('offline');
    }
  };
  useEffect(() => { void look(); }, [user?.uid]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (mode === 'create' && key !== again) { setError(tr(language, '两次输入的不一样。', 'The two entries are different.')); return; }
    setBusy(true);
    setError('');
    try {
      if (!(await savePrivacyKey(key))) setError(t.wrong_privacy_key);
    } catch {
      setError(tr(language, '暂时连不上，请再试一次。', 'Could not connect. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'checking') return <GateCard pose="key" title={t.wallet_locked}><Loader2 className="animate-spin text-blue-600 mx-auto" size={28} /></GateCard>;
  if (mode === 'offline') {
    return (
      <GateCard pose="sleep" title={tr(language, '暂时连不上', 'Can’t connect right now')} text={tr(language, '你的数据还在，稍后再试就好。', 'Your data is safe. Try again in a moment.')}>
        <button onClick={look} className={primaryBtn}><RefreshCw size={18} />{tr(language, '再试一次', 'Try again')}</button>
      </GateCard>
    );
  }

  const creating = mode === 'create';
  return (
    <GateCard pose="key" title={creating ? tr(language, '设定你的隐私密钥', 'Create your privacy key') : t.wallet_locked}
      text={creating
        ? tr(language, '你的记录会先用这把密钥在浏览器里加密，才存到服务器。忘了就没人能帮你找回，请先存进密码管理器。', 'Your records are encrypted with this key in your browser before they are stored. Nobody can recover it for you, so save it in a password manager first.')
        : t.wallet_locked_desc}>
      <form onSubmit={submit} className="space-y-3">
        <input type="password" value={key} onChange={e => { setKey(e.target.value); setError(''); }} aria-label={t.set_privacy_key} aria-invalid={!!error} className={gateInput}
          placeholder={creating ? tr(language, `至少 ${MIN_NEW_KEY} 个字`, `At least ${MIN_NEW_KEY} characters`) : '••••••••'} autoComplete={creating ? 'new-password' : 'current-password'} autoFocus />
        {creating && <>
          <input type="password" value={again} onChange={e => { setAgain(e.target.value); setError(''); }} aria-label={tr(language, '再输入一次', 'Enter it again')} placeholder={tr(language, '再输入一次', 'Enter it again')} className={gateInput} autoComplete="new-password" />
          <label className="flex items-start gap-2.5 text-left text-sm text-gray-600 py-1">
            <input type="checkbox" checked={noted} onChange={e => setNoted(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" />
            {tr(language, '我已经存好这把密钥', 'I have saved this key somewhere safe')}
          </label>
        </>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy || !key || (creating && (key.length < MIN_NEW_KEY || !again || !noted))} className={primaryBtn}>
          {busy && <Loader2 size={18} className="animate-spin" />}
          {busy ? t.checking_key : creating ? tr(language, '设定并开始', 'Create and start') : t.unlock_wallet}
        </button>
      </form>
    </GateCard>
  );
};

export default KeyPage;
