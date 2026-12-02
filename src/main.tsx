import {Component, StrictMode, type ErrorInfo, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface RootBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends Component<{children: ReactNode}, RootBoundaryState> {
  state: RootBoundaryState = {hasError: false, message: ''};

  static getDerivedStateFromError(err: Error): RootBoundaryState {
    return {hasError: true, message: err?.message || 'Unexpected display error'};
  }

  componentDidCatch(_err: Error, _info: ErrorInfo) {
    // Keep broadcast UI recoverable instead of rendering a blank black screen
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-screen bg-[#06080e] text-slate-100 flex flex-col items-center justify-center p-6 gap-4 font-sans">
          <div className="text-lg font-extrabold tracking-wider text-amber-400">
            ASHOKA CABLE TV PLAYOUT
          </div>
          <div className="text-sm text-slate-300 max-w-md text-center">
            Broadcast view encountered a temporary issue and paused safely ({this.state.message}).
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
          >
            Reload Broadcast Studio
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
);

// Signal native Windows WebView2 host once the first visible UI frame has painted
if (typeof window !== 'undefined') {
  const notifyNativePainted = () => {
    try {
      const wv = (window as any).chrome?.webview;
      if (wv && typeof wv.postMessage === 'function') {
        wv.postMessage({type: 'ASHOKA_UI_PAINTED'});
      }
    } catch {}
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(notifyNativePainted);
  });
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const host = window.location.hostname;
  const isLocalDesktop =
    host === '127.0.0.1' ||
    host === 'localhost' ||
    Boolean((window as any).__ASHOKA_INSTALLED_SOFTWARE__);
  if (isLocalDesktop) {
    // Desktop runs directly from local disk on 127.0.0.1:38550 — unregister stale SW caches to prevent black screens after updates
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
  } else if (import.meta.env.PROD && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}
