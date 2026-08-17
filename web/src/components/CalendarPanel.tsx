/**
 * 日历与倒计时面板
 * 倒计时：本地渲染文本位图 → SET_COUNTDOWN
 * 日历设置：星期开始(33)、节假日(35)
 */
import React, { useCallback, useRef, useState } from 'react';
import { useApp } from '../state';
import { useModal } from './Modal';
import { CMD } from '../protocol/constants';

/** 2026 年中国节假日（月<<8|日，与原站一致） */
const HOLIDAYS_2026 = {
  year: 2026,
  entries: [257, 258, 259, 4356, 4622, 527, 528, 529, 530, 531, 532, 533, 534, 535, 4636, 1028, 1029, 1030, 1281, 1282, 1283, 1284, 1285, 5385, 1555, 1556, 1557, 2329, 2330, 2331, 6420, 2561, 2562, 2563, 2564, 2565, 2566, 2567, 6666],
};

export default function CalendarPanel() {
  const app = useApp();
  const { showAlert, showConfirm } = useModal();
  const { write, mtuSize, isConnected, debugMode, addLog } = app;

  const [countdownName, setCountdownName] = useState(() => localStorage.getItem('countdownName') || '');
  const [countdownDate, setCountdownDate] = useState(() => localStorage.getItem('countdownDate') || '');
  const [weekStart, setWeekStart] = useState<0 | 1>(0);
  const [year, setYear] = useState(HOLIDAYS_2026.year);
  const [holidays, setHolidays] = useState<number[]>(HOLIDAYS_2026.entries);

  const busy = !isConnected();

  /** 渲染倒计时文本为 1bpp 位图（本地 canvas） */
  const renderCountdownBitmap = useCallback(
    async (text: string): Promise<{ width: number; height: number; bitmap: Uint8Array } | null> => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      // 测量文本
      ctx.font = 'bold 12px Arial';
      const metrics = ctx.measureText(text);
      const width = Math.ceil(metrics.width) + 4;
      const height = 20;
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = 'black';
      ctx.font = 'bold 12px Arial';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 2, height / 2);
      const img = ctx.getImageData(0, 0, width, height);
      // 1bpp 打包（MSB 优先）
      const rowBytes = Math.ceil(width / 8);
      const bitmap = new Uint8Array(rowBytes * height);
      for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
          const i = (row * width + col) * 4;
          const lum = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
          if (lum < 128) {
            bitmap[row * rowBytes + Math.floor(col / 8)] |= 1 << (7 - (col % 8));
          }
        }
      }
      return { width, height, bitmap };
    },
    [],
  );

  const setCountdown = async () => {
    if (!countdownName || !countdownDate) {
      await showAlert('请输入倒计时名称和日期！');
      return;
    }
    const bitmap = await renderCountdownBitmap(countdownName);
    if (!bitmap) {
      await showAlert('渲染倒计时文本失败！请检查网络连接。');
      return;
    }
    if (bitmap.bitmap.length > 256) {
      await showAlert('文字过长，建议不超过 8 个中文字符。');
      return;
    }
    const target = new Date(countdownDate);
    target.setHours(0, 0, 0, 0);
    const ts = Math.floor(target.getTime() / 1000) + -(new Date().getTimezoneOffset() / 60) * 3600;
    localStorage.setItem('countdownName', countdownName);
    localStorage.setItem('countdownDate', countdownDate);
    const chunkSize = mtuSize - 2;
    const header = [0, (ts >> 24) & 255, (ts >> 16) & 255, (ts >> 8) & 255, ts & 255, bitmap.width & 255, bitmap.height & 255];
    const firstLen = Math.min(bitmap.bitmap.length, chunkSize - header.length);
    await write(CMD.SET_COUNTDOWN, [...header, ...bitmap.bitmap.slice(0, firstLen)]);
    let offset = firstLen;
    while (offset < bitmap.bitmap.length) {
      const len = Math.min(bitmap.bitmap.length - offset, chunkSize - 1);
      await write(CMD.SET_COUNTDOWN, [1, ...bitmap.bitmap.slice(offset, offset + len)]);
      offset += len;
    }
    await showAlert('倒计时已设置！稍后屏幕将自动刷新。');
  };

  const clearCountdown = async () => {
    if (!(await showConfirm('是否清除倒计时？'))) return;
    await write(CMD.SET_COUNTDOWN, [255]);
    localStorage.removeItem('countdownName');
    localStorage.removeItem('countdownDate');
    setCountdownName('');
    setCountdownDate('');
    await showAlert('倒计时已清除！稍后屏幕将自动刷新。');
  };

  const setWeekStartCmd = async (v: 0 | 1) => {
    setWeekStart(v);
    await write(CMD.SET_WEEK_START, [v]);
    await showAlert('设置指令已发送！点击"日历模式"按钮刷新日历查看效果。', '提示');
  };

  const syncHolidays = async () => {
    const data: number[] = [];
    for (const e of holidays) data.push((e >> 8) & 255, e & 255);
    const chunkSize = mtuSize - 2;
    const header = [0, (year >> 8) & 255, year & 255, holidays.length & 255];
    const firstLen = Math.min(data.length, chunkSize - header.length);
    await write(CMD.SET_HOLIDAYS, [...header, ...data.slice(0, firstLen)]);
    let offset = firstLen;
    while (offset < data.length) {
      const len = Math.min(data.length - offset, chunkSize - 1);
      await write(CMD.SET_HOLIDAYS, [1, ...data.slice(offset, offset + len)]);
      offset += len;
    }
    await showAlert('节假日数据已同步！稍后屏幕将自动刷新。', '提示');
  };

  const clearHolidays = async () => {
    await write(CMD.SET_HOLIDAYS, [255]);
    await showAlert('节假日数据已清除！稍后屏幕将自动刷新。', '提示');
  };

  return (
    <div className="card">
      <div className="card-header">📅 日历与倒计时</div>
      <div className="card-body">
        {/* 倒计时 */}
        <div className="flex-container">
          <div className="flex-group">
            <label>倒计时名称:</label>
            <input type="text" value={countdownName} placeholder="如：高考" onChange={(e) => setCountdownName(e.target.value)} />
            <label>日期:</label>
            <input type="date" value={countdownDate} onChange={(e) => setCountdownDate(e.target.value)} />
            <button className="primary" disabled={busy} onClick={() => void setCountdown()}>
              设置倒计时
            </button>
            <button className="secondary" disabled={busy} onClick={() => void clearCountdown()}>
              清除倒计时
            </button>
          </div>
        </div>

        {/* 日历设置 */}
        <hr className="divider" />
        <div className="flex-container">
          <div className="flex-group">
            <label>星期开始:</label>
            <button className={`slot-btn ${weekStart === 0 ? 'selected' : ''}`} disabled={busy} onClick={() => void setWeekStartCmd(0)}>
              星期日
            </button>
            <button className={`slot-btn ${weekStart === 1 ? 'selected' : ''}`} disabled={busy} onClick={() => void setWeekStartCmd(1)}>
              星期一
            </button>
          </div>
        </div>
        <div className="flex-container">
          <div className="flex-group">
            <label>节假日数据:</label>
            <span>{year} 年 ({holidays.length} 条)</span>
            {debugMode && (
              <input
                type="text"
                value={holidays.map((h) => h.toString(16).padStart(4, '0')).join(',')}
                style={{ width: 220, fontSize: 11 }}
                onChange={(e) => {
                  const parts = e.target.value.split(',').map((s) => parseInt(s.trim(), 16)).filter((n) => !Number.isNaN(n));
                  setHolidays(parts);
                }}
                title="十六进制条目，格式 月<<8|日"
              />
            )}
            <button className="primary" disabled={busy} onClick={() => void syncHolidays()}>
              同步
            </button>
            <button className="secondary" disabled={busy} onClick={() => void clearHolidays()}>
              清除
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          提示：节假日数据格式为 月&lt;&lt;8|日（如 0x0101 = 1月1日），可在上方编辑后同步到设备。
        </div>
      </div>
    </div>
  );
}
