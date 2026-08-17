/**
 * 应用主界面
 */
import React, { useEffect, useState } from 'react';
import { useApp, batteryPercent } from './state';
import { ModalProvider } from './components/Modal';
import BlePanel from './components/BlePanel';
import UploadPanel from './components/UploadPanel';
import DevicePanel from './components/DevicePanel';
import CalendarPanel from './components/CalendarPanel';
import DfuPanel from './components/DfuPanel';
import SettingsPanel from './components/SettingsPanel';

/** 太阳图标（浅色模式）——SVG 几何对称，可保证与圆形背景同心 */
function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  );
}

/** 月亮图标（深色模式） */
function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function Header() {
  const { darkMode, setDarkMode, connected, connecting, connMessage, batteryMv, dfuMode, debugMode } = useApp();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const pct = batteryMv != null ? batteryPercent(batteryMv) : null;

  return (
    <>
      <header className="app-header">
        <div className="header-brand">
          <span className="logo">墨</span>
          <span>{dfuMode ? 'DFU 模式' : '墨水屏日历'}</span>
          {debugMode && <span className="header-mode-badge">DEV</span>}
        </div>
        <div className="header-status">
          {/* 连接状态徽章 */}
          {connected ? (
            <span
              title={connMessage || '已连接'}
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--success)',
                background: 'var(--surface-2)',
                border: '1px solid var(--success)',
                borderRadius: 999,
                padding: '3px 10px',
              }}
            >
              🟢 已连接
            </span>
          ) : connecting ? (
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-muted)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 999,
                padding: '3px 10px',
              }}
            >
              🔄 连接中...
            </span>
          ) : (
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-muted)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 999,
                padding: '3px 10px',
              }}
            >
              ⚪ 未连接
            </span>
          )}
          {connected && batteryMv != null && (
            <div className={`header-battery ${pct != null && pct <= 20 ? 'critical' : pct != null && pct <= 50 ? 'low' : ''}`} title={`${batteryMv}mV`}>
              <span className="battery-icon">🔋</span>
              <span>{pct}%</span>
              <span>{(batteryMv / 1000).toFixed(2)}V</span>
            </div>
          )}
          <button className="settings-icon-btn" onClick={() => setSettingsOpen(true)} title="设置" aria-label="设置">
            {darkMode ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </header>
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}

function LogPanel() {
  const { debugMode, logs, clearLog } = useApp();
  if (!debugMode) return null;
  return (
    <div className="card">
      <div className="card-header">
        📜 日志
        <button className="secondary small" style={{ marginLeft: 'auto' }} onClick={clearLog}>
          清空日志
        </button>
      </div>
      <div className="card-body">
        <div className="log-panel">
          {logs.length === 0 && <div style={{ color: 'var(--text-muted)' }}>暂无日志</div>}
          {logs.map((l) => (
            <div key={l.id} className="log-entry">
              <span style={{ opacity: 0.6 }}>[{l.time}]</span> {l.action && <span className="log-action">{l.action}</span>}{' '}
              {l.text}
              {l.count > 1 && <span style={{ opacity: 0.6 }}> ×{l.count}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { darkMode } = useApp();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  return (
    <ModalProvider>
      <Header />
      <BlePanel />
      <UploadPanel />
      <DevicePanel />
      <CalendarPanel />
      <DfuPanel />
      <LogPanel />
      <footer style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, padding: '20px 0' }}>
        NRF_EPD 墨水屏上位机 · 本地复刻版 · 功能与 epdiy.cn 一致
      </footer>
    </ModalProvider>
  );
}
