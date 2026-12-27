import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Loader2, X } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { encryptionService } from '../../services/encryptionService';

// Shoulder-surfing screen: amounts show as *** until the privacy key is typed again.
// The provider lives inside a page, so leaving the page forgets the unlock.
export const MASK = '***';

export const keyMatches = (typed: string): boolean => {
  const key = encryptionService.getKey();
  return !!key && typed === key;
};

/** Asks for the privacy key; calls onUnlock when it matches */
export const KeyPromptModal: React.FC<{ title?: string; onUnlock: () => void; onClose: () => void }> = ({ title, onUnlock, onClose }) => {
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  const [value, setValue] = useState('');
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    // A short pause so the key cannot be guessed by hammering the button
    setTimeout(() => {
      setChecking(false);
      if (keyMatches(value)) onUnlock();
      else { setWrong(true); setValue(''); }
    }, 300);
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[120] flex items-center justify-center p-4 animate-fade-in backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" className="bg-white w-full max-w-sm rounded-2xl shadow-2xl p-5 space-y-4 animate-fade-in-up">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-gray-800"><Lock size={18} className="text-indigo-500" />{title ?? t.pm_title}</div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100" aria-label={t.ip_cancel}><X size={18} /></button>
        </div>
        <p className="text-sm text-gray-500">{t.pm_hint}</p>
        <input type="password" autoFocus autoComplete="off" value={value} onChange={e => { setValue(e.target.value); setWrong(false); }}
          placeholder="••••••••" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        {wrong && <p className="text-sm text-red-600">{t.pm_wrong}</p>}
        <button type="submit" disabled={!value || checking} className="w-full py-2.5 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2">
          {checking && <Loader2 size={16} className="animate-spin" />}{t.pm_unlock}
        </button>
      </form>
    </div>,
    document.body,
  );
};

interface PrivacyMaskValue {
  masked: boolean;
  requestReveal: () => void;
  /** The text, or *** while masked */
  m: (text: string) => string;
}

const PrivacyMaskContext = createContext<PrivacyMaskValue>({ masked: false, requestReveal: () => {}, m: s => s });

export const usePrivacyMask = () => useContext(PrivacyMaskContext);

export const PrivacyMaskProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Without a privacy key there is nothing to check against, so nothing is hidden
  const [revealed, setRevealed] = useState(() => !encryptionService.isConfigured());
  const [prompt, setPrompt] = useState(false);
  const requestReveal = useCallback(() => setPrompt(true), []);
  const value = useMemo<PrivacyMaskValue>(() => ({
    masked: !revealed,
    requestReveal,
    m: (text: string) => (revealed ? text : MASK),
  }), [revealed, requestReveal]);

  return (
    <PrivacyMaskContext.Provider value={value}>
      {children}
      {prompt && <KeyPromptModal onUnlock={() => { setRevealed(true); setPrompt(false); }} onClose={() => setPrompt(false)} />}
    </PrivacyMaskContext.Provider>
  );
};

/** Small bar at the top of a page: tap to show the amounts */
export const MaskBar: React.FC = () => {
  const { masked, requestReveal } = usePrivacyMask();
  const { language } = useAppContext();
  const t = TRANSLATIONS[language];
  if (!masked) return null;
  return (
    <button onClick={requestReveal} className="glass w-full flex items-center justify-center gap-2 py-2 text-sm font-medium text-gray-600 hover:text-gray-900">
      <Lock size={15} className="text-indigo-500" />{t.pm_bar}
    </button>
  );
};
