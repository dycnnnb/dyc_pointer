import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

const navItems = [
  { path: '/', label: '首页' },
  { path: '/features', label: '功能' },
  { path: '/architecture', label: '架构' },
  { path: '/download', label: '下载' },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen relative overflow-hidden">
      {/* 背景装饰：减到 1 个 blob，blur 降到 40px */}
      <div className="blob" style={{ width: 500, height: 500, top: -200, right: -100, background: 'rgba(200, 200, 210, 0.5)' }} />

      {/* 导航栏：移除 backdrop-filter，改用高透明度白色背景 */}
      <nav className="fixed top-0 left-0 right-0 glass z-50">
        <div className="max-w-[980px] mx-auto px-6">
          <div className="flex items-center justify-between h-14">
            <Link to="/" className="flex items-center gap-2">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" />
              </svg>
              <span className="text-sm font-semibold text-gray-800">DYC Pointer</span>
            </Link>

            <div className="hidden md:flex items-center gap-8">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`text-xs transition-colors ${
                    location.pathname === item.path
                      ? 'text-gray-900 font-medium'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-gray-200/50">
            <div className="px-6 py-4 space-y-4">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`block text-sm ${
                    location.pathname === item.path
                      ? 'text-gray-900 font-medium'
                      : 'text-gray-500'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        )}
      </nav>

      <main className="relative z-10 pt-14">
        {children}
      </main>

      <footer className="relative z-10 border-t border-gray-200/50 mt-20">
        <div className="max-w-[980px] mx-auto px-6 py-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-xs text-gray-400">
              DYC Pointer — 开源 AI 桌面助手 · Electron + MiMo AI
            </p>
            <div className="flex items-center gap-6">
              <a href="https://github.com" className="text-xs text-gray-400 hover:text-gray-700 transition-colors">GitHub</a>
              <a href="https://xiaomimimo.com" className="text-xs text-gray-400 hover:text-gray-700 transition-colors">MiMo API</a>
              <Link to="/download" className="text-xs text-gray-400 hover:text-gray-700 transition-colors">下载</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
