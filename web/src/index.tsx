import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { applyTheme, loadTheme } from './utils/theme';

// Set the theme before the first paint so the page never flashes the wrong colours
applyTheme(loadTheme());

// 获取 HTML 中的渲染根节点（对应 index.html 中的 <div id="root"></div>）
const rootElement = document.getElementById('root');
if (!rootElement) {
  // 如果找不到根节点，程序无法运行，抛出错误
  throw new Error("Could not find root element to mount to");
}

// 创建 React 渲染根
const root = ReactDOM.createRoot(rootElement);

// 将整个应用程序 (App 组件) 渲染到页面上
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);