import React, { useState } from 'react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import { Mail, Lock, LogIn, UserPlus, Loader2, User } from 'lucide-react';
import { Language } from '../types';
import Mai, { Wordmark } from '../components/Mai';
import { tr } from '../components/health/healthUi';

const LoginPage: React.FC<{ connecting?: boolean }> = ({ connecting }) => {
    const { login, registerWithEmail, loginWithEmail, language, setLanguage } = useAppContext();
    const t = TRANSLATIONS[language];

    const [isRegistering, setIsRegistering] = useState(false);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    const handleEmailAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email || !password) return;
        if (isRegistering && !name) return;

        setLoading(true);
        try {
            if (isRegistering) {
                await registerWithEmail(email, password, name);
            } else {
                await loginWithEmail(email, password);
            }
        } catch (error) {
            // Error handling done in Context
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center p-4">
            {/* Language Switch */}
            <div className="absolute top-4 right-4">
                <button
                    onClick={() => setLanguage(language === Language.EN ? Language.ZH : Language.EN)}
                    className="text-xs font-bold text-gray-500 bg-white px-3 py-1.5 rounded-full shadow-sm hover:text-blue-600"
                >
                    {language === Language.EN ? 'ZH' : 'EN'}
                </button>
            </div>

            <div className="w-full max-w-md bg-white rounded-3xl shadow-xl overflow-hidden animate-fade-in-up">
                <div className="px-8 pt-8 text-center">
                    <Mai pose="wave" size={132} className="mx-auto mb-3 animate-float" />
                    <h1 className="text-3xl mb-1"><Wordmark /></h1>
                    <p className="text-gray-500 text-sm">{connecting
                        ? tr(language, '登录后就能连接你的 AI', 'Sign in to connect your AI')
                        : tr(language, '跟你的 AI 聊聊天，就记好每一天', 'Chat with your AI, and your life keeps itself')}</p>
                </div>

                <div className="p-8">
                    {/* Google Login (Primary) */}
                    <button
                        onClick={login}
                        className="w-full bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-medium hover:bg-gray-50 transition-colors flex items-center justify-center gap-3 mb-6 shadow-sm group"
                    >
                        <img src={`${import.meta.env.BASE_URL}google-logo.svg`} alt="Google" className="w-5 h-5 group-hover:scale-110 transition-transform" />
                        <span className="font-semibold">{t.login_google}</span>
                    </button>

                    {/* Divider */}
                    <div className="relative mb-6">
                        <div className="absolute inset-0 flex items-center">
                            <div className="w-full border-t border-gray-100"></div>
                        </div>
                        <div className="relative flex justify-center text-xs uppercase">
                            <span className="bg-white px-2 text-gray-400 font-medium tracking-wider">{t.or_continue}</span>
                        </div>
                    </div>

                    {/* Email Form */}
                    <form onSubmit={handleEmailAuth} className="space-y-4">
                        {isRegistering && (
                            <div className="animate-fade-in-down">
                                <label className="block text-xs font-bold text-gray-500 mb-1 ml-1">{t.name}</label>
                                <div className="relative">
                                    <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                        placeholder={t.name_placeholder}
                                        required={isRegistering}
                                    />
                                </div>
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1 ml-1">{t.email}</label>
                            <div className="relative">
                                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                    placeholder={t.email_placeholder}
                                    required
                                />
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1 ml-1">{t.password}</label>
                            <div className="relative">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                    placeholder={t.password_placeholder}
                                    required
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-gray-900 text-white py-3.5 rounded-xl font-bold hover:bg-black transition-colors flex items-center justify-center gap-2 shadow-lg shadow-gray-200"
                        >
                            {loading ? <Loader2 size={20} className="animate-spin" /> : (isRegistering ? <UserPlus size={18} /> : <LogIn size={18} />)}
                            {isRegistering ? t.register : t.sign_in}
                        </button>
                    </form>

                    <div className="text-center mt-4">
                        <button
                            onClick={() => setIsRegistering(!isRegistering)}
                            className="text-sm text-blue-600 font-semibold hover:underline"
                        >
                            {isRegistering ? t.have_account : t.no_account}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LoginPage;