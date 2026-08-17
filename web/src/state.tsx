/**
 * 全局应用状态（React Context）
 */
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { BleConnection, DeviceCapabilities, DeviceConfig, ImagePreview } from './ble/connection';
import { DfuManager, DfuInfo } from './ble/dfu';
import { CMD, DEFAULT_INTERLEAVED, DEFAULT_MTU, DEVICE_NAME_PREFIX } from './protocol/constants';
import type { ColorMode } from './protocol/screens';
import { findModelByDriver } from './protocol/screens';

export interface LogEntry {
  time: string;
  text: string;
  action: string;
  count: number;
  id: number;
}

export interface PreviewState extends ImagePreview {}

interface AppContextValue {
  // 调试
  debugMode: boolean;
  setDebugMode: (v: boolean) => void;
  // 连接
  connected: boolean;
  setConnected: (v: boolean) => void;
  dfuMode: boolean;
  setDfuMode: (v: boolean) => void;
  dfuAvailable: boolean;
  setDfuAvailable: (v: boolean) => void;
  logs: LogEntry[];
  addLog: (text: string, action?: string) => void;
  clearLog: () => void;
  // 设备参数
  epdDriver: string;
  setEpdDriver: (v: string) => void;
  epdPins: string;
  setEpdPins: (v: string) => void;
  canvasSize: string;
  setCanvasSize: (v: string) => void;
  ditherMode: ColorMode;
  setDitherMode: (v: ColorMode) => void;
  ditherAlg: string;
  setDitherAlg: (v: string) => void;
  ditherStrength: number;
  setDitherStrength: (v: number) => void;
  ditherBrightness: number;
  setDitherBrightness: (v: number) => void;
  ditherContrast: number;
  setDitherContrast: (v: number) => void;
  mtuSize: number;
  setMtuSize: (v: number) => void;
  interleavedCount: number;
  setInterleavedCount: (v: number) => void;
  clockEnable: boolean;
  setClockEnable: (v: boolean) => void;
  slots: { count: number; usedMask: number };
  setSlots: (v: { count: number; usedMask: number }) => void;
  selectedSlot: number;
  setSelectedSlot: (v: number) => void;
  statusText: string;
  setStatusText: (v: string) => void;
  showStatus: boolean;
  setShowStatus: (v: boolean) => void;
  sending: boolean;
  setSending: (v: boolean) => void;
  bleNamePrefix: string;
  setBleNamePrefix: (v: string) => void;
  previewImage: PreviewState | null;
  setPreviewImage: (v: PreviewState | null) => void;
  rleSupport: boolean;
  setRleSupport: (v: boolean) => void;
  a0FixEnabled: boolean;
  setA0FixEnabled: (v: boolean) => void;
  batteryMv: number | null;
  setBatteryMv: (v: number | null) => void;
  fwVersion: string | null;
  chipType: string;
  slotSupported: boolean;
  dfuStatus: string;
  dfuProgress: number;
  connError: string;
  setConnError: (v: string) => void;
  connecting: boolean;
  setConnecting: (v: boolean) => void;
  connMessage: string;
  setConnMessage: (v: string) => void;
  // 外观
  darkMode: boolean;
  setDarkMode: (v: boolean) => void;
  // 底层
  ble: BleConnection;
  dfu: DfuManager;
  write: (cmd: number, data?: string | Uint8Array | number[], withResponse?: boolean) => Promise<boolean>;
  isConnected: () => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

/** 电池电压 → 百分比（与原站 k0 一致） */
export function batteryPercent(mv: number): number {
  const v = (mv * 2047) / 3600;
  if (v > 1705) return 100;
  if (v > 1584) return 28 + Math.floor(((v - 1584) * 72) / 121);
  if (v > 1360) return 4 + Math.floor(((v - 1360) * 24) / 224);
  if (v > 1136) return Math.floor(((v - 1136) * 4) / 224);
  return 0;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [debugMode, setDebugMode] = useState(() => new URLSearchParams(window.location.search).get('debug') === 'true');
  const [connected, setConnected] = useState(false);
  const [dfuMode, setDfuMode] = useState(false);
  const [dfuAvailable, setDfuAvailable] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [epdDriver, setEpdDriver] = useState('01');
  const [epdPins, setEpdPins] = useState('');
  const [canvasSize, setCanvasSize] = useState('4.2_400_300');
  const [ditherMode, setDitherMode] = useState<ColorMode>('BW');
  const [ditherAlg, setDitherAlg] = useState('floydSteinberg');
  const [ditherStrength, setDitherStrength] = useState(1);
  const [ditherBrightness, setDitherBrightness] = useState(1);
  const [ditherContrast, setDitherContrast] = useState(1.2);
  const [mtuSize, setMtuSize] = useState(DEFAULT_MTU);
  const [interleavedCount, setInterleavedCount] = useState(() => parseInt(localStorage.getItem('interleavedCount') || '10', 10));
  const [clockEnable, setClockEnable] = useState(true);
  const [slots, setSlots] = useState({ count: 0, usedMask: 0 });
  const [selectedSlot, setSelectedSlot] = useState(-1);
  const [statusText, setStatusText] = useState('');
  const [showStatus, setShowStatus] = useState(false);
  const [sending, setSending] = useState(false);
  const [bleNamePrefix, setBleNamePrefix] = useState(() => localStorage.getItem('bleNamePrefix') || '');
  const [previewImage, setPreviewImage] = useState<PreviewState | null>(null);
  const [rleSupport, setRleSupport] = useState(false);
  const [a0FixEnabled, setA0FixEnabled] = useState(false);
  const [batteryMv, setBatteryMv] = useState<number | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [fwVersion, setFwVersion] = useState<string | null>(null);
  const [chipType, setChipType] = useState('nrf5');
  const [slotSupported, setSlotSupported] = useState(false);
  const [dfuStatus, setDfuStatus] = useState('');
  const [dfuProgress, setDfuProgress] = useState(0);
  const [connError, setConnError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connMessage, setConnMessage] = useState('');

  const addLog = useCallback((text: string, action = '') => {
    setLogs((prev) => {
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      if (prev.length > 0) {
        const last = prev[prev.length - 1];
        if (last.text === text && last.action === action) {
          const arr = [...prev];
          arr[arr.length - 1] = { ...last, count: last.count + 1 };
          return arr;
        }
      }
      const entry: LogEntry = { time, text, action, count: 1, id: Date.now() + Math.random() };
      const arr = [...prev, entry];
      return arr.length > 20 ? arr.slice(-20) : arr;
    });
  }, []);

  const clearLog = useCallback(() => setLogs([]), []);

  const dfu = useMemo(() => {
    return new DfuManager({
      onStatus: (text) => {
        addLog(text);
        setDfuStatus(text);
      },
      onProgress: (pct) => {
        setDfuProgress(pct);
      },
      onAlert: async (message, title) => {
        window.alert(`${title ? `[${title}] ` : ''}${message}`);
      },
      onConfirm: async (message, title) => window.confirm(`${title ? `[${title}] ` : ''}${message}`),
    });
  }, [addLog]);

  const ble = useMemo(() => {
    const conn = new BleConnection({
      onLog: (text, dir) => addLog(text, dir || ''),
      onStatus: (text) => {
        setStatusText(text);
      },
      onVersion: (v, s, c) => {
        setFwVersion(v);
        setSlotSupported(s);
        setChipType(c);
      },
      onBattery: (mv) => setBatteryMv(mv),
      onSlots: (count, usedMask) => setSlots({ count, usedMask }),
      onCapabilities: (caps) => {
        if (caps.mtu !== undefined) {
          setMtuSize(caps.mtu);
          conn.mtu = caps.mtu;
        }
        if (caps.rleSupport !== undefined) setRleSupport(caps.rleSupport);
        if (caps.clockEnable !== undefined) setClockEnable(caps.clockEnable);
        if (caps.dfuSupported !== undefined) setDfuAvailable(caps.dfuSupported);
        if (caps.a0Fix !== undefined) setA0FixEnabled(caps.a0Fix);
      },
      onConfig: (cfg: DeviceConfig) => {
        setEpdPins(cfg.pins);
        setEpdDriver(cfg.driver);
        if (cfg.slot !== undefined) setSelectedSlot(cfg.slot);
        // 根据驱动自动选择颜色模式与画布尺寸
        const model = findModelByDriver(cfg.driver);
        if (model) {
          setDitherMode(model.color);
          setCanvasSize(model.size);
        }
      },
      onImagePreview: (p) => setPreviewImage(p),
      onDisconnected: () => {
        setConnected(false);
        setConnecting(false);
        setConnMessage('⚠️ 蓝牙连接已断开');
      },
      onSidReceived: () => {
        /* 本地版跳过服务器鉴权 */
      },
      onDfuDetected: () => {
        setDfuMode(true);
        setDfuAvailable(true);
        setConnected(true);
        setConnecting(false);
        setConnMessage(`✅ 已连接 ${conn.device?.name || ''}（DFU 模式）`);
      },
      onConnected: () => {
        setConnected(true);
        setDfuMode(false);
        setConnecting(false);
        setConnMessage(`✅ 已连接 ${conn.device?.name || ''}`);
      },
      onConnectError: (msg: string) => {
        setConnecting(false);
        setConnMessage(`❌ ${msg}`);
        setConnError(msg);
      },
    });
    conn.dfuDetector = (server) => dfu.attachServer(server);
    return conn;
  }, [addLog, dfu]);

  const write = useCallback(
    (cmd: number, data?: string | Uint8Array | number[], withResponse = true) => ble.write(cmd, data, withResponse),
    [ble],
  );

  const isConnected = useCallback(() => ble.isConnected, [ble]);

  const setInterleavedCountCb = useCallback(
    (v: number) => {
      localStorage.setItem('interleavedCount', String(v));
      setInterleavedCount(v);
      ble.interleavedCount = v;
    },
    [ble],
  );

  const setBleNamePrefixCb = useCallback((v: string) => {
    localStorage.setItem('bleNamePrefix', v);
    setBleNamePrefix(v);
  }, []);

  const value: AppContextValue = {
    debugMode,
    setDebugMode,
    connected,
    setConnected,
    dfuMode,
    setDfuMode,
    dfuAvailable,
    setDfuAvailable,
    logs,
    addLog,
    clearLog,
    epdDriver,
    setEpdDriver,
    epdPins,
    setEpdPins,
    canvasSize,
    setCanvasSize,
    ditherMode,
    setDitherMode,
    ditherAlg,
    setDitherAlg,
    ditherStrength,
    setDitherStrength,
    ditherBrightness,
    setDitherBrightness,
    ditherContrast,
    setDitherContrast,
    mtuSize,
    setMtuSize,
    interleavedCount,
    setInterleavedCount: setInterleavedCountCb,
    clockEnable,
    setClockEnable,
    slots,
    setSlots,
    selectedSlot,
    setSelectedSlot,
    statusText,
    setStatusText,
    showStatus,
    setShowStatus,
    sending,
    setSending,
    bleNamePrefix,
    setBleNamePrefix: setBleNamePrefixCb,
    previewImage,
    setPreviewImage,
    rleSupport,
    setRleSupport,
    a0FixEnabled,
    setA0FixEnabled,
    batteryMv,
    setBatteryMv,
    fwVersion,
    chipType,
    slotSupported,
    dfuStatus,
    dfuProgress,
    connError,
    setConnError,
    connecting,
    setConnecting,
    connMessage,
    setConnMessage,
    darkMode,
    setDarkMode,
    ble,
    dfu,
    write,
    isConnected,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

export { CMD, DEVICE_NAME_PREFIX };
