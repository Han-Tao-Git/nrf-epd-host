/**
 * 设置面板（右侧抽屉）
 */
import React from 'react';
import { useApp } from '../state';
import { DEVICE_NAME_PREFIX } from '../protocol/constants';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function SettingsPanel({ open, onClose }: Props) {
  const app = useApp();
  const {
    darkMode,
    setDarkMode,
    debugMode,
    setDebugMode,
    mtuSize,
    setMtuSize,
    interleavedCount,
    setInterleavedCount,
    bleNamePrefix,
    setBleNamePrefix,
    isConnected,
  } = app;

  return (
    <>
      {open && <div className="settings-backdrop" onClick={onClose} />}
      <div className={`settings-panel ${open ? 'open' : ''}`}>
        <div className="settings-header">
          <span>设置</span>
          <button className="settings-close" onClick={onClose} title="关闭">
            ✕
          </button>
        </div>
        <div className="settings-body">
          <div className="settings-section">
            <div className="settings-section-title">外观</div>
            <div className="settings-row">
              <span className="settings-label">{darkMode ? '🌙' : '☀️'} 深色模式</span>
              <button className={`settings-toggle ${darkMode ? 'on' : ''}`} onClick={() => setDarkMode(!darkMode)}>
                <span className="settings-toggle-thumb" />
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">开发模式</div>
            <div className="settings-row">
              <span className="settings-label">启用开发模式（显示高级选项）</span>
              <button className={`settings-toggle ${debugMode ? 'on' : ''}`} onClick={() => setDebugMode(!debugMode)}>
                <span className="settings-toggle-thumb" />
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">蓝牙连接</div>
            <div className="settings-row">
              <span className="settings-label" title="扫描时过滤蓝牙设备名称">
                扫描过滤
              </span>
              <button
                className={`settings-toggle ${bleNamePrefix ? 'on' : ''}`}
                onClick={() => setBleNamePrefix(bleNamePrefix ? '' : DEVICE_NAME_PREFIX)}
              >
                <span className="settings-toggle-thumb" />
              </button>
            </div>
            {debugMode && (
              <>
                <div className="settings-row">
                  <span className="settings-label">确认间隔（连续无响应写次数）</span>
                  <input
                    className="settings-input"
                    type="number"
                    value={interleavedCount}
                    placeholder="10"
                    min={0}
                    max={50}
                    onChange={(e) => setInterleavedCount(parseInt(e.target.value, 10))}
                  />
                </div>
                <div className="settings-row">
                  <span className="settings-label">MTU（当前 {mtuSize}）</span>
                  <input
                    className="settings-input"
                    type="number"
                    value={mtuSize}
                    min={20}
                    max={247}
                    onChange={(e) => setMtuSize(parseInt(e.target.value, 10))}
                  />
                </div>
              </>
            )}
          </div>

          <div className="settings-section">
            <div className="settings-section-title">说明</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.8 }}>
              本软件为 epdiy.cn 网页上位机的本地复刻版。
              <br />
              支持浏览器：Chrome / Edge（电脑、Android）、Bluefy（iOS）。
              <br />
              蓝牙名称过滤默认开启（NRF_EPD_ 前缀）。
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
