import React from 'react';

// 定义 Logo 组件接收的参数
interface LogoProps {
  size?: number;     // 标志的大小（像素）
  className?: string; // 额外的 CSS 类名
}

/** Logo 组件：显示应用的图标 */
const Logo: React.FC<LogoProps> = ({ size = 32, className = '' }) => {
  return (
    // 使用 flex 居中容器包裹图标
    <div className={`flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
      <img
        src={`${import.meta.env.BASE_URL}logo.svg`} // 指向 /public/logo.svg（预览版在子路径下）
        alt="Logo"
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
};

export default Logo;