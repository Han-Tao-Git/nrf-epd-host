/**
 * 固件升级面板（DFU）
 */
import React, { useRef, useState } from 'react';
import { useApp } from '../state';
import { useModal } from './Modal';

export default function DfuPanel() {
  const { dfu, dfuStatus, dfuProgress } = useApp();
  const { showAlert, showConfirm } = useModal();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [localStatus, setLocalStatus] = useState('');

  const status = localStatus || dfuStatus;

  const handleUpgrade = async () => {
    setBusy(true);
    setLocalStatus('');
    try {
      const files = fileRef.current?.files;
      if (!files || files.length === 0) {
        await showAlert('请选择固件文件（.bin）。', '提示');
        return;
      }
      if (!dfu.isAvailable()) {
        await showAlert(
          '未检测到 DFU 模式设备。\n\n请先在设备上进入 DFU 模式（如设备支持），或重启设备后连接名为 NRF-DFU 的蓝牙设备，再执行升级。',
          '提示',
        );
        return;
      }
      if (!(await showConfirm('即将升级固件，升级期间请不要做任何操作，如果升级失败可多重试几次。是否继续？', '升级确认'))) {
        return;
      }
      // 通过隐藏 input 传递文件，复用 DfuManager.start 完整流程
      const hiddenInput = document.querySelector<HTMLInputElement>('#dfu-file');
      if (hiddenInput && fileRef.current?.files) {
        try {
          const dt = new DataTransfer();
          dt.items.add(fileRef.current.files[0]);
          hiddenInput.files = dt.files;
        } catch {
          // 某些浏览器不支持 DataTransfer 写入，使用直接流程
          await dfu.start();
          return;
        }
      }
      await dfu.start();
    } catch (e) {
      console.error(e);
      const msg = `DFU 失败: ${(e as Error).message || e}`;
      setLocalStatus(msg);
      await showAlert(msg, '提示');
    } finally {
      setBusy(false);
    }
  };

  const handleEnterDfu = async () => {
    if (dfu.isAvailable()) {
      await handleUpgrade();
    } else {
      if (await showConfirm('即将重启进入 DFU 模式，是否继续？', '确认')) {
        await showAlert(
          '已发送进入 DFU 模式指令，请连接到名为 NRF-DFU 的蓝牙继续固件升级。(注意：部分系统可能有蓝牙缓存，导致搜到的还是原来的蓝牙名，请彻底退出打开上位机的浏览器后，到系统设置开关一次蓝牙，再重新连接）',
          '提示',
        );
      }
    }
  };

  const handleExitDfu = async () => {
    if (dfu.isAvailable() && (await showConfirm('即将重启设备并退出 DFU 模式，是否继续？', '确认'))) {
      await dfu.resetChip();
    }
  };

  return (
    <div className="card">
      <div className="card-header">🔧 固件升级</div>
      <div className="card-body">
        <div className="flex-container">
          <div className="flex-group">
            <label>固件文件:</label>
            <input ref={fileRef} type="file" accept=".bin" id="dfu-file" />
            <button className="danger" disabled={busy} onClick={() => void handleEnterDfu()}>
              开始升级
            </button>
            <button className="secondary" disabled={busy} onClick={() => void handleExitDfu()}>
              退出 DFU
            </button>
          </div>
        </div>
        {status && (
          <div className="flex-container">
            <div className="flex-group" style={{ flex: 1 }}>
              <label>状态:</label>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>{status}</span>
            </div>
          </div>
        )}
        {dfuProgress > 0 && dfuProgress < 100 && (
          <div className="flex-container">
            <progress value={dfuProgress} max={100} style={{ flex: 1 }} />
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{dfuProgress.toFixed(0)}%</span>
          </div>
        )}
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
          提示：升级前请确保设备电量充足。若设备已进入 DFU 模式（蓝牙名变为 NRF-DFU），连接后可直接升级；升级完成后设备会自动重启。若升级失败可多重试几次。
        </div>
      </div>
    </div>
  );
}
