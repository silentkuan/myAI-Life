import React, { useState } from 'react';
import { NavLink, Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Wallet, TrendingUp, LogOut, User as UserIcon, Settings, Landmark, HeartPulse, Plus, Sun, Moon, X, ChevronRight } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { TRANSLATIONS } from '../constants';
import Logo from './Logo';
import { Wordmark } from './Mai';
import ConfirmationModal from './ConfirmationModal';
import Notification from './Notification';

/**
 * Layout 组件：定义了 App 的核心结构，包括侧边栏、移动端导航和整体布局
 * 功能：
 * 1. 显示全局通知和登出确认框
 * 2. 提供侧边栏导航菜单（桌面端）和悬浮底部导航（移动端，带「+」快速新增）
 * 3. 切换深色 / 浅色主题（语言、货币、汇率在设置页）
 */
const Layout: React.FC = () => {
  const { language, user, logout, notification, hideNotification, theme, toggleTheme } = useAppContext();
  const t = TRANSLATIONS[language];
  const location = useLocation();
  const navigate = useNavigate();
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);

  const navItems = [
    { path: '/', icon: LayoutDashboard, label: t.dashboard, short: t.nav_home },
    { path: '/finance', icon: Wallet, label: t.income_expense, short: t.nav_finance },
    { path: '/stocks', icon: TrendingUp, label: t.stocks, short: t.nav_stocks },
    { path: '/banks', icon: Landmark, label: t.banks, short: t.nav_banks },
    { path: '/health', icon: HeartPulse, label: t.health, short: t.nav_health },
    { path: '/settings', icon: Settings, label: t.settings, short: t.settings },
  ];
  // 手机底部导航只放前五项；设置从右上角头像进入
  const mobileNavItems = navItems.slice(0, 5);
  const currentItem = navItems.find(item => item.path === location.pathname);

  // 「+」可以新增的东西，以及对应的页面
  const quickAddItems = [
    { path: '/finance', icon: Wallet, label: t.add_transaction },
    { path: '/stocks', icon: TrendingUp, label: t.add_stock },
    { path: '/banks', icon: Landmark, label: t.add_bank },
  ];

  const startQuickAdd = (path: string) => {
    setIsQuickAddOpen(false);
    navigate(path, { state: { quickAdd: true } });
  };

  // 在收支 / 股票 / 银行页面，「+」直接打开该页的新增表单；其他页面先让用户选
  const handlePlusClick = () => {
    if (quickAddItems.some(item => item.path === location.pathname)) startQuickAdd(location.pathname);
    else setIsQuickAddOpen(true);
  };

  const handleConfirmLogout = () => {
    logout();
    setIsLogoutConfirmOpen(false);
  };

  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? t.theme_light : t.theme_dark;

  const logoutConfirm = (
    <ConfirmationModal
      isOpen={isLogoutConfirmOpen}
      title={t.confirm_logout_title}
      message={t.confirm_logout_msg}
      onConfirm={handleConfirmLogout}
      onCancel={() => setIsLogoutConfirmOpen(false)}
      confirmLabel={t.logout}
      cancelLabel={t.cancel}
      isDestructive
    />
  );

  const avatar = (size: string) => user?.photoURL ? (
    <img src={user.photoURL} alt="" className={`${size} rounded-full object-cover`} />
  ) : (
    <div className={`${size} rounded-full bg-blue-100 flex items-center justify-center text-blue-600`}>
      <UserIcon size={16} />
    </div>
  );

  // --- 正常渲染布局 ---
  return (
    <div className="flex h-[100dvh]">
      {notification && <Notification notification={notification} onClose={hideNotification} />}
      {logoutConfirm}

      {/* 侧边栏 - 仅桌面端可见 */}
      <aside className="hidden md:flex flex-col w-64 shrink-0 m-4 mr-0 glass p-4">
        <div className="px-2 py-3 flex items-center gap-2.5">
          <Logo size={32} />
          <h1 className="text-xl"><Wordmark /></h1>
        </div>

        <nav className="flex-1 mt-4 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-200 ${isActive
                  ? 'accent-gradient text-white font-semibold shadow-lg shadow-blue-500/25'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                }`
              }
            >
              <item.icon size={20} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <button onClick={toggleTheme} className="flex items-center gap-3 px-4 py-3 rounded-2xl text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors">
          <ThemeIcon size={20} />
          <span>{themeLabel}</span>
        </button>

        <div className="mt-2 pt-3 border-t hairline flex items-center gap-3 px-2">
          {avatar('w-9 h-9')}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-800 truncate">{user?.displayName || 'User'}</p>
            <p className="text-xs text-gray-500 truncate">{user?.email}</p>
          </div>
          <button onClick={() => setIsLogoutConfirmOpen(true)} title={t.logout} aria-label={t.logout} className="p-2 rounded-xl text-gray-400 hover:text-red-500 hover:bg-gray-100 transition-colors">
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col h-full min-w-0 relative">
        {/* 移动端页眉：只有标题、主题切换和头像 */}
        <header className="md:hidden flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo size={28} />
            <h1 className="text-lg font-bold text-gray-900 truncate">{currentItem?.label ?? 'myAI-Life'}</h1>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={toggleTheme} title={themeLabel} aria-label={themeLabel} className="w-10 h-10 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 transition-colors">
              <ThemeIcon size={20} />
            </button>
            <Link to="/settings" aria-label={t.settings} className="w-10 h-10 flex items-center justify-center rounded-full">
              {avatar('w-8 h-8')}
            </Link>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 pt-2 md:p-8 scroll-smooth pb-28 md:pb-8">
          <Outlet />
        </main>

        {/* 移动端悬浮导航 + 「+」按钮 */}
        <div className="md:hidden fixed bottom-0 inset-x-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto">
            <nav className="glass-strong rounded-full flex-1 flex justify-between p-1.5">
              {mobileNavItems.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) =>
                    `flex flex-col items-center justify-center flex-1 min-w-0 h-12 rounded-full transition-colors ${isActive ? 'bg-blue-500/15 text-blue-600' : 'text-gray-500'}`
                  }
                >
                  <item.icon size={20} />
                  <span className="text-[10px] font-medium mt-0.5 leading-none">{item.short}</span>
                </NavLink>
              ))}
            </nav>
            <button onClick={handlePlusClick} aria-label={t.quick_add} className="accent-gradient w-[3.75rem] h-[3.75rem] shrink-0 rounded-full flex items-center justify-center text-white shadow-lg shadow-blue-500/40 active:scale-95 transition-transform">
              <Plus size={28} strokeWidth={2.5} />
            </button>
          </div>
        </div>

        {/* 「+」的选择面板 */}
        {isQuickAddOpen && (
          <div className="md:hidden fixed inset-0 z-40 bg-black/50 flex items-end animate-fade-in" onClick={() => setIsQuickAddOpen(false)}>
            <div role="dialog" aria-label={t.quick_add} className="glass-strong w-full rounded-t-3xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-fade-in-up" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between px-2 pb-2">
                <h2 className="text-base font-bold text-gray-900">{t.quick_add}</h2>
                <button onClick={() => setIsQuickAddOpen(false)} aria-label={t.cancel} className="w-10 h-10 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100">
                  <X size={20} />
                </button>
              </div>
              {quickAddItems.map(item => (
                <button key={item.path} onClick={() => startQuickAdd(item.path)} className="w-full flex items-center gap-3 px-2 py-3 rounded-2xl text-left text-gray-800 hover:bg-gray-100 transition-colors">
                  <span className="w-11 h-11 rounded-2xl bg-blue-500/15 text-blue-600 flex items-center justify-center"><item.icon size={20} /></span>
                  <span className="flex-1 font-medium">{item.label}</span>
                  <ChevronRight size={18} className="text-gray-400" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default Layout;
