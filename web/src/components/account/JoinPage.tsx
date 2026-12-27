import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { accountService, AccountApiError } from '../../services/accountService';
import { tr } from '../health/healthUi';
import GateCard, { gateInput, primaryBtn } from './GateCard';

/** Signed in, but not a member yet: ask for the invite code */
const JoinPage: React.FC = () => {
  const { language, refreshAccount } = useAppContext();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await accountService.join(code.trim());
      await refreshAccount();
    } catch (err) {
      const kind = err instanceof AccountApiError ? err.code : '';
      setError(kind === 'blocked' ? tr(language, '这个账号不能加入。', 'This account cannot join.')
        : kind === 'too-many-requests' ? tr(language, '试太多次了，请一小时后再试。', 'Too many tries. Please wait an hour.')
          : kind === 'invalid-invite' || kind === 'invalid-argument' ? tr(language, '邀请码不对、用过了，或已过期。', 'This code is wrong, already used, or expired.')
            : tr(language, '暂时连不上，请再试一次。', 'Could not connect. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GateCard pose="wave" title={tr(language, '嗨，我是小麦！', 'Hi, I’m Mai!')}
      text={tr(language, '目前只开放给受邀的朋友。请输入你收到的邀请码。', 'myAI-Life is invite-only for now. Enter the code you were given.')}>
      <form onSubmit={join} className="space-y-3">
        <input value={code} onChange={e => { setCode(e.target.value); setError(''); }} aria-label={tr(language, '邀请码', 'Invite code')} placeholder={tr(language, '邀请码', 'Invite code')}
          className={gateInput} autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={100} autoFocus />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={code.trim().length < 10 || busy} className={primaryBtn}>{busy && <Loader2 size={18} className="animate-spin" />}{tr(language, '加入', 'Join')}</button>
      </form>
    </GateCard>
  );
};

export default JoinPage;
