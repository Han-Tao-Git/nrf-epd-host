/**
 * 蓝牙连接面板
 */
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../state';
import { useModal } from './Modal';
import { SCREEN_MODELS } from '../protocol/screens';
import { CMD, DEVICE_NAME_PREFIX } from '../protocol/constants';

export default function BlePanel() {
  const app = useApp();
  const { showAlert, showConfirm } = useModal();
  const {
    debugMode,
    connected,
    setConnected,
    ble,
    dfu,
    addLog,
    epdDriver,
    setEpdDriver,
    epdPins,
    setEpdPins,
    chipType,
    fwVersion,
    slotSupported,
    bleNamePrefix,
    setBleNamePrefix,
    write,
    setSelectedSlot,
    setSlots,
    setDfuMode,
    setDfuAvailable,
    setRleSupport,
    setA0FixEnabled,
    setBatteryMv,
    setPreviewImage,
    setMtuSize,
    setDitherMode,
    setCanvasSize,
    mtuSize,
    interleavedCount,
    setInterleavedCount,
    dfuMode,
  } = app;

  const [manualName, setManualName] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pinWizardOpen, setPinWizardOpen] = useState(false);

  // 连接状态（全局）：connecting / connMessage / connError
  const { connError, setConnError, connecting, setConnecting, connMessage, setConnMessage } = app;

  // 连接错误弹窗（全局状态由 BleConnection 回调更新）
  const errorShownRef = useRef(false);
  useEffect(() => {
    if (connError && !errorShownRef.current) {
      errorShownRef.current = true;
      void showAlert(connError, '连接失败');
      const timer = setTimeout(() => {
        errorShownRef.current = false;
        setConnError('');
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [connError, setConnError, showAlert]);

  const handleConnect = async () => {
    if (connected) {
      await ble.disconnect();
      setConnMessage('⚠️ 已断开连接');
      return;
    }
    // 浏览器不支持 Web Bluetooth 时直接提示
    if (!('bluetooth' in navigator)) {
      await showAlert(
        '当前浏览器不支持 Web Bluetooth！\n\n请使用以下浏览器打开本页面：\n• 电脑: Chrome / Edge\n• Android: Chrome / Edge\n• iOS: Bluefy 浏览器',
        '浏览器不支持',
      );
      return;
    }
    const prefix = bleNamePrefix || undefined;
    setConnecting(true);
    setConnMessage('⏳ 正在连接，请在浏览器弹出的设备列表中选择 NRF_EPD 开头的设备...');
    // 连接结果由 BleConnection 回调（onConnected/onConnectError/onDisconnected）更新
    const ok = await ble.connect(prefix);
    if (!ok) setConnecting(false);
    void ok;
  };

  const handleReconnect = () => {
    void ble.reconnect();
  };

  const handleScanResult = async (text: string) => {
    // 扫码结果通常是设备名或 URL，直接按名称前缀连接
    setScannerOpen(false);
    addLog(`扫码识别结果: ${text}`);
    const name = text.trim();
    if (!name) return;
    await ble.connect(name);
  };

  const handleDriverChange = (v: string) => {
    setEpdDriver(v);
    const model = SCREEN_MODELS.find((m) => m.value === v);
    if (model) {
      setDitherMode(model.color);
      setCanvasSize(model.size);
    }
  };

  const sendPins = async () => {
    if (slotSupported && !(await showConfirm('切换驱动可能会导致图片槽位重新分配（已上传的图片也会无法访问），是否继续？', '警告'))) return;
    await write(CMD.SET_PINS, epdPins);
    setTimeout(() => void write(CMD.INIT, epdDriver), 500);
  };

  const parsePins = (hexStr: string) => {
    if (hexStr.length < 14) {
      return { mosi: 255, sclk: 255, cs: 255, dc: 255, rst: 255, busy: 255, bs: 255, en: 255, enInv: false };
    }
    const enByte = hexStr.length >= 16 ? parseInt(hexStr.substring(14, 16), 16) : 0;
    const isNrf5 = chipType.includes('nrf5');
    return {
      mosi: parseInt(hexStr.substring(0, 2), 16),
      sclk: parseInt(hexStr.substring(2, 4), 16),
      cs: parseInt(hexStr.substring(4, 6), 16),
      dc: parseInt(hexStr.substring(6, 8), 16),
      rst: parseInt(hexStr.substring(8, 10), 16),
      busy: parseInt(hexStr.substring(10, 12), 16),
      bs: parseInt(hexStr.substring(12, 14), 16),
      en: enByte === 255 ? 255 : isNrf5 ? enByte & 127 : enByte,
      enInv: isNrf5 ? (enByte === 255 ? false : !!(enByte & 128)) : false,
    };
  };

  const pinsToHex = (p: ReturnType<typeof parsePins>): string => {
    const isNrf5 = chipType.includes('nrf5');
    let s = [p.mosi, p.sclk, p.cs, p.dc, p.rst, p.busy, p.bs]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
    s += ((isNrf5 && p.enInv ? 128 : 0) | p.en).toString(16).padStart(2, '0');
    return s;
  };

  const openPinWizard = () => {
    if (!connected || epdPins) return;
    setPinWizardOpen(true);
  };

  const pinOptions: { value: number; label: string }[] = [{ value: 255, label: '未设置' }];
  if (chipType === 'da14585') {
    const ports = [
      { port: 0, count: 8 },
      { port: 1, count: 6 },
      { port: 2, count: 10 },
      { port: 3, count: 8 },
    ];
    for (const { port, count } of ports) {
      for (let i = 0; i < count; i++) pinOptions.push({ value: (port << 4) | i, label: `P${port}_${i}` });
    }
  } else {
    for (let i = 0; i < 32; i++) pinOptions.push({ value: i, label: `P0.${String(i).padStart(2, '0')}` });
    if (chipType.includes('nrf52840')) {
      for (let i = 0; i < 16; i++) pinOptions.push({ value: 32 + i, label: `P1.${String(i).padStart(2, '0')}` });
    }
  }

  const PinSelect = ({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) => (
    <div className="flex-group">
      <label>{label}</label>
      <select value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))}>
        {pinOptions.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="card">
      <div className="card-header">🔗 蓝牙连接</div>
      <div className="card-body">
        <div className="flex-container">
          <div className="flex-group">
            <button className="primary" onClick={() => void handleConnect()}>
              {connected ? '断开' : '连接'}
            </button>
            <button className="secondary" onClick={handleReconnect} disabled={!connected}>
              重连
            </button>
            <button className="secondary" onClick={() => setScannerOpen(true)} disabled={connected}>
              📷 扫码
            </button>
            {debugMode && (
              <button className="secondary" onClick={() => addLog('扫码模式已开启')}>
                清空日志
              </button>
            )}
          </div>
          {debugMode && !dfuMode && (
            <div className="flex-group right">
              <label>驱动</label>
              <select value={epdDriver} onChange={(e) => handleDriverChange(e.target.value)}>
                {SCREEN_MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {debugMode && !dfuMode && (
            <div className="flex-group">
              <label>引脚</label>
              <span className="input-group">
                <input type="text" value={epdPins} onChange={(e) => setEpdPins(e.target.value)} placeholder="例: 0a0d0c0b0e0f10ff" />
                <button className="input-group-btn" title="引脚配置向导" onClick={openPinWizard} disabled={!connected}>
                  ⚙
                </button>
              </span>
              <button className="primary" onClick={() => void sendPins()} disabled={!connected}>
                确定
              </button>
            </div>
          )}
        </div>

        {/* 手动输入名称连接 */}
        <div className="flex-container">
          <div className="flex-group">
            <label>蓝牙名称</label>
            <span className="input-group">
              <input type="text" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="输入蓝牙名称..." />
              <button
                className="primary"
                onClick={async () => {
                  if (!manualName.trim()) return;
                  setConnecting(true);
                  setConnMessage(`⏳ 正在连接 ${manualName.trim()} ...`);
                  const ok = await ble.connect(manualName.trim());
                  if (!ok) setConnecting(false);
                }}
              >
                连接
              </button>
            </span>
          </div>
          <div className="flex-group right">
            <label>名称过滤</label>
            <button
              className={`settings-toggle ${bleNamePrefix ? 'on' : ''}`}
              title="扫描时过滤蓝牙设备名称"
              onClick={() => setBleNamePrefix(bleNamePrefix ? '' : DEVICE_NAME_PREFIX)}
            >
              <span className="settings-toggle-thumb" />
            </button>
          </div>
        </div>

        {/* 设备信息 */}
        {connected && (
          <div className="flex-container" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {fwVersion && <span>固件: {fwVersion}</span>}
            <span>芯片: {chipType}</span>
            {slotSupported && <span>槽位: 支持</span>}
            <span>MTU: {mtuSize}</span>
            <span>交错: {interleavedCount}</span>
          </div>
        )}

        {/* 连接状态条 */}
        {connMessage && (
          <div
            className="flex-container"
            style={{
              fontSize: 13,
              fontWeight: 600,
              padding: '8px 12px',
              borderRadius: 8,
              margin: '8px 0',
              border: '1px solid',
              background: 'var(--surface-2)',
              color: connMessage.startsWith('✅')
                ? 'var(--success)'
                : connMessage.startsWith('❌') || connMessage.startsWith('⚠️')
                  ? 'var(--danger)'
                  : 'var(--text-muted)',
              borderColor: connMessage.startsWith('✅')
                ? 'var(--success)'
                : connMessage.startsWith('❌') || connMessage.startsWith('⚠️')
                  ? 'var(--danger)'
                  : 'var(--border)',
            }}
          >
            <span>{connMessage}</span>
            {connected && (
              <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, opacity: 0.8 }}>
                （设备信息：{fwVersion ? `固件 ${fwVersion}` : '读取中...'} · 芯片 {chipType}）
              </span>
            )}
          </div>
        )}
        {connError && !connected && (
          <div className="flex-container" style={{ fontSize: 13, color: 'var(--danger)' }}>
            <span>⚠️ {connError}</span>
          </div>
        )}
        {!('bluetooth' in navigator) && (
          <div
            className="flex-container"
            style={{
              fontSize: 13,
              color: 'var(--danger)',
              background: 'var(--surface-2)',
              border: '1px solid var(--danger)',
              borderRadius: 8,
              padding: 10,
              margin: '8px 0',
            }}
          >
            <span>
              ⚠️ 当前浏览器未启用 Web Bluetooth（navigator.bluetooth 不存在）。<br />
              <b>Linux 系统的已知原因与解决办法：</b>
              <br />
              新版 Chrome/Edge（Linux 版）默认关闭了 Web Bluetooth 特性，需要带参数启动浏览器：
              <br />
              <code style={{ background: 'var(--surface)', padding: '2px 6px', borderRadius: 4 }}>
                google-chrome --enable-features=WebBluetooth http://localhost:5173
              </code>
              <br />
              <b>最简单的方式：</b>运行项目根目录的 <b>start-epd-host.sh</b> 脚本（自动启动服务器并以正确参数打开浏览器）。
              <br />
              Windows 用户若也遇到此提示：检查 edge://policy 中是否有 DefaultWebBluetoothGuardSetting 策略、edge://settings/content/bluetooth 权限，或换用 Chrome 测试。
            </span>
          </div>
        )}
      </div>

      {/* 扫码弹窗 */}
      {scannerOpen && (
        <div className="scanner-overlay" onClick={(e) => e.target === e.currentTarget && setScannerOpen(false)}>
          <div className="scanner-container">
            <div className="scanner-header">
              <span>扫码连接蓝牙</span>
              <button className="scanner-close" onClick={() => setScannerOpen(false)}>
                ✕
              </button>
            </div>
            <div id="qr-scanner-container">
              <div className="scanner-start-overlay">
                <button className="primary" onClick={() => showAlert('请将设备上的二维码对准摄像头。\n\n注意：本机版暂未内置摄像头扫码库，可改为手动输入设备蓝牙名称连接。')}>
                  点击开始扫码
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 引脚配置向导 */}
      {pinWizardOpen && (() => {
        const p = parsePins(epdPins);
        const update = (patch: Partial<typeof p>) => {
          const next = { ...p, ...patch };
          setEpdPins(pinsToHex(next));
        };
        return (
          <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setPinWizardOpen(false)}>
            <div className="modal-container">
              <div className="modal-content">
                <div className="modal-title">引脚配置向导</div>
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <PinSelect label="MOSI" value={p.mosi} onChange={(v) => update({ mosi: v })} />
                  <PinSelect label="SCLK" value={p.sclk} onChange={(v) => update({ sclk: v })} />
                  <PinSelect label="CS" value={p.cs} onChange={(v) => update({ cs: v })} />
                  <PinSelect label="DC" value={p.dc} onChange={(v) => update({ dc: v })} />
                  <PinSelect label="RST" value={p.rst} onChange={(v) => update({ rst: v })} />
                  <PinSelect label="BUSY" value={p.busy} onChange={(v) => update({ busy: v })} />
                  <PinSelect label="BS" value={p.bs} onChange={(v) => update({ bs: v })} />
                  {chipType.includes('nrf5') && (
                    <div className="flex-group">
                      <label>电源使能</label>
                      <select value={p.en} onChange={(v) => update({ en: parseInt(v.target.value, 10) })}>
                        <option value={255}>未设置</option>
                        {pinOptions.filter((o) => o.value !== 255).map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <label>低电平有效</label>
                      <button className={`settings-toggle ${p.enInv ? 'on' : ''}`} onClick={() => update({ enInv: !p.enInv })}>
                        <span className="settings-toggle-thumb" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="modal-actions">
                  <button className="secondary" onClick={() => setPinWizardOpen(false)}>
                    取消
                  </button>
                  <button className="primary" onClick={() => setPinWizardOpen(false)}>
                    确定
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
