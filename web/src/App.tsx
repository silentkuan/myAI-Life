import React, { useState } from 'react';
// 使用 HashRouter 处理前端路由（适合静态站点部署）
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
// 导入全局状态管理器和 Hook
import { AppProvider, useAppContext } from './AppContext';
// 导入各个页面组件和 UI 元素
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import FinancePage from './pages/FinancePage';
import StockPage from './pages/StockPage';
import BankPage from './pages/BankPage';
import HealthPage from './pages/HealthPage';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';
import Mai from './components/Mai';
import JoinPage from './components/account/JoinPage';
import KeyPage from './components/account/KeyPage';
import ConnectPage from './components/account/ConnectPage';
import { connectRequest } from './services/accountService';
import { Loader2 } from 'lucide-react';

// 路由组件：负责根据登录状态显示不同的内容
const AppRoutes = () => {
    // 从 Context 中获取用户信息和全局加载状态
    const { user, loading, account, accountChecked, isPrivacyKeySet } = useAppContext();
    // Opened by an AI app that wants to connect (/?connect=<id>)
    const [connectId, setConnectId] = useState<string | null>(connectRequest.read);

    const closeConnect = () => { connectRequest.clear(); setConnectId(null); };

    // 如果应用还在初始化（如检查 Firebase 登录状态），显示加载动画
    if (loading || (user && !accountChecked)) {
        return (
            <div className="h-screen w-full flex flex-col items-center justify-center bg-gray-50">
                <Mai size={96} className="mb-4 animate-float" />
                <Loader2 className="animate-spin text-blue-600" size={32} />
            </div>
        );
    }

    // 强制登录策略：如果没有登录用户，直接显示登录页面
    if (!user) {
        return <LoginPage connecting={!!connectId} />;
    }

    // Signed in without a membership. If the check itself failed (account = null) the app opens and
    // the server still refuses whatever this login may not see
    if (account && !account.member) return <JoinPage />;

    // The owner's key is already on the server; everyone else needs theirs on this device first
    if (connectId && account?.owner) return <ConnectPage id={connectId} onClose={closeConnect} />;
    if (!isPrivacyKeySet) return <KeyPage />;
    if (connectId) return <ConnectPage id={connectId} onClose={closeConnect} />;

    // 核心路由配置
    return (
        <Router>
            <Routes>
                {/* 使用 Layout 共享布局（包含侧边栏或导航栏） */}
                <Route path="/" element={<Layout />}>
                    {/* 默认首页显示仪表盘 */}
                    <Route index element={<Dashboard />} />
                    {/* 其他主要功能页面 */}
                    <Route path="finance" element={<FinancePage />} />
                    <Route path="stocks" element={<StockPage />} />
                    <Route path="banks" element={<BankPage />} />
                    <Route path="health" element={<HealthPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                </Route>
                {/* 捕获所有无效路径并重定向回首页 */}
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
        </Router>
    );
};

// 根组件：使用 AppProvider 包裹整个应用，确保全局状态可用
function App() {
    return (
        <AppProvider>
            <AppRoutes />
        </AppProvider>
    );
}

export default App;
