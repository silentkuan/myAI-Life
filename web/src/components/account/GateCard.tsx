import React from 'react';
import { Languages, LogOut } from 'lucide-react';
import { useAppContext } from '../../AppContext';
import { TRANSLATIONS } from '../../constants';
import { Language } from '../../types';
import Mai, { MaiPose } from '../Mai';

export const primaryBtn = 'w-full accent-gradient text-white font-bold py-3.5 rounded-2xl transition-opacity hover:opacity-90 shadow-lg shadow-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2';
export const gateInput = 'w-full border rounded-2xl px-4 py-3.5 text-base text-center font-semibold outline-none transition-all bg-white text-gray-900 border-gray-300 focus:ring-4 focus:ring-blue-500/20 focus:border-blue-500';

/** The one-card screens shown before the app itself: join, privacy key, connect an AI */
const GateCard: React.FC<{ pose: MaiPose; title: React.ReactNode; text?: React.ReactNode; children: React.ReactNode }> = ({ pose, title, text, children }) => {
  const { language, setLanguage, logout, user } = useAppContext();
  const t = TRANSLATIONS[language];
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center p-4">
      <div className="glass p-6 sm:p-8 max-w-md w-full text-center animate-fade-in-up">
        <Mai pose={pose} size={124} className="mx-auto mb-2 animate-float" />
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{title}</h1>
        {text && <p className="text-gray-500 mb-6 leading-relaxed text-sm">{text}</p>}
        {children}
        <div className="mt-6 pt-4 border-t hairline flex items-center justify-between gap-3 text-sm text-gray-500">
          <button onClick={() => setLanguage(language === Language.EN ? Language.ZH : Language.EN)} className="flex items-center gap-1.5 py-2 hover:text-blue-600"><Languages size={16} />{language === Language.EN ? '中文' : 'English'}</button>
          <span className="truncate text-xs">{user?.email}</span>
          <button onClick={logout} className="flex items-center gap-1.5 py-2 hover:text-red-500 whitespace-nowrap"><LogOut size={16} />{t.logout}</button>
        </div>
      </div>
    </div>
  );
};

export default GateCard;
