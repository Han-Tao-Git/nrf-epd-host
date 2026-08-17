/**
 * 设备控制面板：时钟/刷新模式、清屏、重启、重置、开发命令、槽位管理、轮播
 */
import React, { useState } from 'react';
import { useApp } from '../state';
import { useModal } from './Modal';
import { CMD } from '../protocol/constants';

export default function DevicePanel() {
  const app = useApp();
  const { showAlert, showConfirm } = useModal();
  const {
    connected,
    sending,
    write,
    addLog,
    mtuSize,
    clockEnable,
    setClockEnable,
    slots,
    selectedSlot,
    setSelectedSlot,
    previewImage,
    setPreviewImage,
    isConnected,
    ble,
    debugMode,
  } = app;

  const [devCmd, setDevCmd] = useState('');
  const [slideInterval, setSlideInterval] = useState(60);

  const busy = !isConnected() || sending;

  const setMode = async (mode: number) => {
    if (mode === 2 && clockEnable && !(await showConfirm('时钟模式是否支持局刷以实际效果为准，三色屏不建议长期开启时钟，长期局刷可能影响屏幕寿命或者烧屏，是否继续？', '提醒'))) {
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const tz = -(new Date().getTimezoneOffset() / 60);
    const data = new Uint8Array([(now >> 24) & 255, (now >> 16) & 255, (now >> 8) & 255, now & 255, tz, mode]);
    if (await write(CMD.SET_TIME, data)) {
      await showAlert('屏幕刷新完成前请不要操作！', '指令已发送');
    }
  };

  const clearScreen = async () => {
    if (!(await showConfirm('是否清除屏幕内容（刷为白色）?'))) return;
    if (await write(CMD.CLEAR)) {
      await showAlert('屏幕刷新完成前请不要操作！', '指令已发送');
    }
  };

  const resetDevice = async () => {
    if (!(await showConfirm('是否重启设备？', '提示'))) return;
    await write(CMD.SYS_RESET);
  };

  const factoryReset = async () => {
    if (!(await showConfirm('此操作将会擦除所有用户设置，恢复到刚刷机后的状态，是否继续？', '警告'))) return;
    await write(CMD.CFG_ERASE);
  };

  const sendDevCmd = async () => {
    if (!devCmd.trim()) return;
    const bytes: number[] = [];
    const hex = devCmd.replace(/\s/g, '');
    for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.substr(i, 2), 16));
    if (bytes[0] === 152 && mtuSize < bytes.length) {
      // 152 命令分块发送
      for (let i = 1; i < bytes.length; i += mtuSize - 2) {
        const chunk = bytes.slice(i, i + mtuSize - 2);
        await write(152, [i - 1, ...chunk]);
      }
    } else {
      await write(bytes[0], bytes.length > 1 ? bytes.slice(1) : undefined);
    }
  };

  const showSlot = async (slot: number) => {
    await write(CMD.SET_SLOT, [1, slot]);
  };

  const previewSlot = async (slot: number) => {
    setPreviewImage({ slot, width: 0, height: 0, colors: '', dataUrl: '', loading: true, total: 0, received: 0 });
    await write(CMD.GET_IMAGE, [slot]);
  };

  const freeSlot = async (slot: number) => {
    if (!(await showConfirm(`是否确认删除槽位 ${slot} 的图片？此操作不可恢复！`, '警告'))) return;
    await write(CMD.FREE_SLOT, [slot]);
  };

  const startSlide = async () => {
    if (!(await showConfirm(`即将开启图片轮播模式，间隔：${slideInterval} 分钟，是否继续？点击设备控制下的其它模式按钮可退出轮播模式。`, '提示'))) return;
    await write(CMD.SET_SLIDE, [(slideInterval >> 8) & 255, slideInterval & 255]);
  };

  const setTimeMode = (mode: number) => () => void setMode(mode);

  return (
    <div className="card">
      <div className="card-header">🎛 设备控制</div>
      <div className="card-body">
        <div className="flex-container">
          <div className="flex-group">
            <button className="primary" disabled={busy} onClick={setTimeMode(1)}>
              日历模式
            </button>
            <button className="primary" disabled={busy} onClick={setTimeMode(2)}>
              {clockEnable ? '时钟模式' : '刷新模式'}
            </button>
            <button className="secondary" disabled={busy} onClick={() => void clearScreen()}>
              清除屏幕
            </button>
          </div>
        </div>

        {debugMode && (
          <div className="flex-container">
            <div className="flex-group">
              <button className="primary" disabled={busy} onClick={() => void resetDevice()}>
                重启设备
              </button>
              <button className="danger" disabled={busy} onClick={() => void factoryReset()}>
                重置设备
              </button>
            </div>
            <div className="flex-group right">
              <input type="text" value={devCmd} onChange={(e) => setDevCmd(e.target.value)} placeholder="HEX 命令，如 0a01ff" style={{ width: 160 }} />
              <button className="primary" disabled={busy} onClick={() => void sendDevCmd()}>
                发送命令
              </button>
            </div>
          </div>
        )}

        {/* 槽位管理 */}
        {slots.count > 0 && (
          <>
            <hr className="divider" />
            <div className="flex-container">
              <div className="flex-group">
                <label>槽位:</label>
                {Array.from({ length: slots.count }, (_, i) => (
                  <div key={i} className="flex-group" style={{ gap: 4 }}>
                    <button
                      className={`slot-btn ${selectedSlot === i ? 'selected' : ''}`}
                      onClick={() => setSelectedSlot(selectedSlot === i ? -1 : i)}
                      title={slots.usedMask & (1 << i) ? '已使用' : '空闲'}
                    >
                      {slots.usedMask & (1 << i) ? '●' : '○'} {i}
                    </button>
                    <button className="secondary small" disabled={busy} onClick={() => void showSlot(i)}>
                      显示
                    </button>
                    <button className="secondary small" disabled={busy || !(slots.usedMask & (1 << i))} onClick={() => void previewSlot(i)}>
                      预览
                    </button>
                    <button className="danger small" disabled={busy || !(slots.usedMask & (1 << i))} onClick={() => void freeSlot(i)}>
                      删除
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* 轮播 */}
        <hr className="divider" />
        <div className="flex-container">
          <div className="flex-group">
            <label>间隔:</label>
            <input type="number" value={slideInterval} min={1} style={{ maxWidth: 80 }} onChange={(e) => setSlideInterval(parseInt(e.target.value, 10))} />
            <span> 分钟</span>
            <button className="primary" disabled={busy} onClick={() => void startSlide()}>
              启动轮播
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
