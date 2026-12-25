import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// 仅在安全上下文（HTTPS / localhost）注册 Service Worker；
// 局域网 HTTP 访问时静默跳过，避免报错；未来接入 HTTPS/Tailscale 域名后自动生效。
if (window.isSecureContext && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 静默忽略注册失败，不影响页面正常使用
    });
  });
}
