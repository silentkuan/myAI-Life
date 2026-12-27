
import React, { useState, useEffect } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import { User, Lock, Save, Loader2, Image as ImageIcon, Shield, AlertTriangle, Key, LogOut, Activity, SlidersHorizontal, Sun, Moon } from 'lucide-react';
import { Currency, Language } from '../types';
import RatesStatus from '../components/RatesStatus';
import ConfirmationModal from '../components/ConfirmationModal';
import { ConnectAiCard, InvitesCard, MyDataCard } from '../components/account/AccountCards';
import { tr } from '../components/health/healthUi';

const SettingsPage: React.FC = () => {
    const { user, updateUserProfile, updateUserPassword, language, setLanguage, baseCurrency, setBaseCurrency, theme, toggleTheme, isPrivacyKeySet, savePrivacyKey, removePrivacyKey, logout, showNotification } = useAppContext();
    const t = TRANSLATIONS[language];

    const [displayName, setDisplayName] = useState(user?.displayName || '');
    const [photoURL, setPhotoURL] = useState(user?.photoURL || '');
    const [newPassword, setNewPassword] = useState('');

    // Privacy Key State
    const [privacyKey, setPrivacyKey] = useState('');
    const [showKeyInput, setShowKeyInput] = useState(false);
    const [savingKey, setSavingKey] = useState(false);

    const [loadingProfile, setLoadingProfile] = useState(false);
    const [loadingPassword, setLoadingPassword] = useState(false);
    const [isActionLoading, setIsActionLoading] = useState(false);
    const [msg, setMsg] = useState('');

    // Confirmation Modal State
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        isDestructive: false,
        confirmLabel: 'Confirm'
    });

    const handleUpdateProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoadingProfile(true);
        setMsg('');
        try {
            await updateUserProfile(displayName, photoURL);
            setMsg(t.success_update);
        } catch (error: any) {
            alert("Error: " + error.message);
        } finally {
            setLoadingProfile(false);
        }
    };

    const handleChangePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newPassword || newPassword.length < 6) {
            alert(t.password_too_short);
            return;
        }
        setLoadingPassword(true);
        setMsg('');
        try {
            await updateUserPassword(newPassword);
            setMsg(t.success_update);
            setNewPassword('');
        } catch (error: any) {
            alert("Error: " + error.message + " (You may need to re-login first)");
        } finally {
            setLoadingPassword(false);
        }
    };

    const handleSaveKey = async () => {
        if (!privacyKey || savingKey) return;
        setSavingKey(true);
        try {
            // A key that cannot read the existing encrypted data is refused
            const accepted = await savePrivacyKey(privacyKey);
            if (!accepted) {
                showNotification('error', t.wrong_privacy_key);
                return;
            }
            setShowKeyInput(false);
            setPrivacyKey('');
            showNotification('success', t.privacy_key_set_success);
        } finally {
            setSavingKey(false);
        }
    };

    const handleClearKey = () => {
        setConfirmModal({
            isOpen: true,
            title: t.disable_encryption_title,
            message: t.disable_encryption_msg,
            onConfirm: async () => {
                setIsActionLoading(true);
                try {
                    await new Promise(r => setTimeout(r, 500));
                    removePrivacyKey();
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                } finally {
                    setIsActionLoading(false);
                }
            },
            isDestructive: true,
            confirmLabel: t.update
        });
    };

    const handleLogoutClick = () => {
        setConfirmModal({
            isOpen: true,
            title: t.confirm_logout_title,
            message: t.confirm_logout_msg,
            onConfirm: async () => {
                setIsActionLoading(true);
                try {
                    await logout();
                    setConfirmModal(prev => ({ ...prev, isOpen: false }));
                } finally {
                    setIsActionLoading(false);
                }
            },
            isDestructive: true,
            confirmLabel: t.logout
        });
    };

    if (!user) return <div className="p-8 text-center text-gray-500">{t.settings_unavailable_guest}</div>;

    return (
        <div className="space-y-6 max-w-2xl mx-auto pb-20">
            <ConfirmationModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                isDestructive={confirmModal.isDestructive}
                confirmLabel={confirmModal.confirmLabel}
                isLoading={isActionLoading}
            />

            <h2 className="text-2xl font-bold text-gray-800">{t.settings}</h2>

            {msg && (
                <div className="bg-green-100 border border-green-200 text-green-700 px-4 py-3 rounded-lg flex items-center gap-2 animate-fade-in">
                    <span>{msg}</span>
                </div>
            )}

            {/* Preferences: language, currency, theme and exchange rates */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <h3 className="text-lg font-bold flex items-center gap-2 mb-4 text-gray-800">
                    <SlidersHorizontal size={20} className="text-blue-600" /> {t.preferences}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="block">
                        <span className="block text-sm font-medium text-gray-700 mb-1">{t.language_label}</span>
                        <select value={language} onChange={e => setLanguage(e.target.value as Language)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                            <option value={Language.EN}>English</option>
                            <option value={Language.ZH}>中文</option>
                        </select>
                    </label>
                    <label className="block">
                        <span className="block text-sm font-medium text-gray-700 mb-1">{t.base_currency}</span>
                        <select value={baseCurrency} onChange={e => setBaseCurrency(e.target.value as Currency)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                            {Object.values(Currency).map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </label>
                    <div>
                        <span className="block text-sm font-medium text-gray-700 mb-1">{t.appearance}</span>
                        <button onClick={toggleTheme} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm flex items-center gap-2 text-gray-700 hover:bg-gray-50">
                            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                            {theme === 'dark' ? t.theme_light : t.theme_dark}
                        </button>
                    </div>
                </div>
                <div className="mt-4">
                    <span className="block text-sm font-medium text-gray-700 mb-1">{t.exchange_rates}</span>
                    <RatesStatus />
                </div>
            </div>

            <ConnectAiCard />
            <InvitesCard />

            {/* Data Privacy Section */}
            <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10">
                    <Shield size={100} className="text-indigo-600" />
                </div>
                <h3 className="text-lg font-bold flex items-center gap-2 mb-4 text-indigo-900">
                    <Shield size={20} className="text-indigo-600" /> {tr(language, '隐私和加密', 'Privacy & encryption')}
                </h3>

                <p className="text-sm text-gray-600 mb-4 leading-relaxed">
                    {tr(language, '记录先在你的浏览器用隐私密钥加密，才存到服务器。连接 AI 时，服务器会加密保存这把密钥，因为 AI 要用它读你的记录；所以管理服务器的人技术上有办法解开。全部断开后，服务器会删除这把密钥。',
                        'Records are encrypted with your privacy key in this browser before they are stored. While an AI is connected, the server also keeps that key, sealed, because the AI needs it to read your records, so whoever runs the server could technically open them. Once every AI is disconnected, the server deletes the key.')}
                </p>

                {isPrivacyKeySet ? (
                    <div className="bg-green-50 border border-green-200 rounded-xl p-4">
                        <div className="flex items-center gap-2 text-green-800 font-bold mb-2">
                            <Lock size={18} /> {tr(language, '加密已开启', 'Encryption is on')}
                        </div>
                        <p className="text-xs text-green-700 mb-3">
                            {tr(language, '这台设备已经存着你的密钥。', 'Your key is saved on this device.')}
                        </p>
                        <button
                            onClick={handleClearKey}
                            className="text-xs text-red-500 hover:text-red-700 underline"
                        >
                            {tr(language, '从这台设备清除密钥', 'Clear the key from this device')}
                        </button>
                    </div>
                ) : (
                    <div>
                        {!showKeyInput ? (
                            <button
                                onClick={() => setShowKeyInput(true)}
                                className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-indigo-700 flex items-center gap-2"
                            >
                                <Key size={16} /> Set Privacy Key
                            </button>
                        ) : (
                            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 animate-fade-in">
                                <label className="block text-xs font-bold text-gray-700 mb-1">Enter Data PIN / Password</label>
                                <input
                                    type="password"
                                    value={privacyKey}
                                    onChange={(e) => setPrivacyKey(e.target.value)}
                                    className="w-full px-3 py-2 border rounded-lg mb-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                                    placeholder="Enter a secure key..."
                                />
                                <div className="flex items-start gap-2 mb-3">
                                    <AlertTriangle size={16} className="text-amber-500 flex-shrink-0 mt-0.5" />
                                    <p className="text-[10px] text-gray-500">
                                        <strong>Important:</strong> If you lose this key, you cannot recover your encrypted data.
                                        You must enter the same key on other devices to access your data.
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        onClick={handleSaveKey}
                                        disabled={savingKey}
                                        className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold hover:bg-indigo-700 disabled:opacity-60 flex items-center gap-2"
                                    >
                                        {savingKey && <Loader2 size={14} className="animate-spin" />}
                                        {savingKey ? t.checking_key : t.enable_encryption}
                                    </button>
                                    <button
                                        onClick={() => setShowKeyInput(false)}
                                        className="text-gray-500 px-3 py-1.5 text-sm hover:text-gray-700"
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <MyDataCard />

            {/* Profile Section */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                <h3 className="text-lg font-bold flex items-center gap-2 mb-4 text-gray-800">
                    <User size={20} className="text-blue-600" /> {t.profile}
                </h3>

                <form onSubmit={handleUpdateProfile} className="space-y-4">
                    <div className="flex items-center gap-4 mb-6">
                        <div className="w-16 h-16 rounded-full bg-gray-200 flex items-center justify-center overflow-hidden border-2 border-white shadow">
                            {photoURL ? (
                                <img src={photoURL} alt="Profile" className="w-full h-full object-cover" />
                            ) : (
                                <User size={32} className="text-gray-400" />
                            )}
                        </div>
                        <div className="flex-1">
                            <label className="block text-xs font-bold text-gray-500 mb-1">{t.photo_url}</label>
                            <div className="relative">
                                <ImageIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                                <input
                                    type="text"
                                    value={photoURL}
                                    onChange={(e) => setPhotoURL(e.target.value)}
                                    className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                    placeholder="https://example.com/avatar.jpg"
                                />
                            </div>
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 mb-1">{t.display_name}</label>
                        <input
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                        />
                    </div>

                    <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={loadingProfile}
                            className="bg-blue-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-blue-700 flex items-center gap-2"
                        >
                            {loadingProfile ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                            {t.update_profile}
                        </button>
                    </div>
                </form>
            </div>

            {/* Password Section (Only if email provider) */}
            {user.providerData.some(p => p.providerId === 'password') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
                    <h3 className="text-lg font-bold flex items-center gap-2 mb-4 text-gray-800">
                        <Lock size={20} className="text-orange-500" /> {t.account_settings}
                    </h3>

                    <form onSubmit={handleChangePassword} className="space-y-4">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1">{t.new_password}</label>
                            <input
                                type="password"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-orange-500 outline-none"
                                placeholder="Min 6 characters"
                            />
                        </div>

                        <div className="flex justify-end">
                            <button
                                type="submit"
                                disabled={loadingPassword}
                                className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded-lg font-medium hover:bg-gray-50 flex items-center gap-2"
                            >
                                {loadingPassword ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
                                {t.change_password}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <div className="pt-8 flex justify-center">
                <button
                    onClick={handleLogoutClick}
                    className="text-red-600 hover:bg-red-50 px-6 py-2 rounded-xl flex items-center gap-2 font-semibold transition-colors border border-red-200"
                >
                    <LogOut size={18} /> {t.logout}
                </button>
            </div>
        </div>
    );
};

export default SettingsPage;
