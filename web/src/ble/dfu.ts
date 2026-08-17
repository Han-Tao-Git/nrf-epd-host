/**
 * DFU 固件升级模块（等价移植自 epdiy.cn 上位机 DFU 流程）
 * 传统 Nordic 风格：CALL 特征命令 [opcode, 0, ...payload]，响应超时 2000ms
 */
import { UUID, DFU_CMD, DFU_TIMEOUT } from '../protocol/constants';

export interface DfuInfo {
  dfuVersion: number;
  pageSize: number;
  pageCount: number;
  chip: string;
  appStartPage: number;
  appPages: number;
  bleMtuSize: number;
}

export interface DfuCallbacks {
  onStatus: (text: string) => void;
  onProgress: (percent: number) => void;
  onAlert: (message: string, title?: string) => void;
  onConfirm: (message: string, title?: string) => Promise<boolean>;
}

const CHIP_NAMES: Record<number, string> = {
  0xffffffff: 'UNKNOWN',
  0x00000082: 'nRF51822',
  0x0000008a: 'nRF52832',
  0x0000008e: 'nRF52810',
  0x0000008f: 'nRF52840',
  0x00000099: 'nRF52833',
  0x0000009c: 'nRF52805',
};

function chipName(code: Uint8Array): string {
  const v = code[0] | (code[1] << 8) | (code[2] << 16) | (code[3] << 24);
  return CHIP_NAMES[v >>> 0] || `0x${(v >>> 0).toString(16)}`;
}

function le16(v: number): number[] {
  return [v & 0xff, (v >> 8) & 0xff];
}

export class DfuManager {
  private dfuService: BluetoothRemoteGATTService | null = null;
  private dfuInfoCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private dfuCallCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private dfuBufferCharacteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private dfuInfoData: DfuInfo | null = null;
  private pendingResponse: { resolve: (v: Uint8Array) => void; reject: (e: Error) => void } | null = null;
  private notificationHandler: ((ev: Event) => void) | null = null;

  constructor(private cb: DfuCallbacks) {}

  /** 当前是否已挂载 DFU 服务 */
  isAvailable(): boolean {
    return this.dfuCallCharacteristic !== null;
  }

  /** 尝试挂载 DFU 服务 */
  async attachServer(server: BluetoothRemoteGATTServer): Promise<boolean> {
    this.reset();
    if (!server) return false;
    try {
      this.dfuService = await server.getPrimaryService(UUID.DFU_SERVICE);
    } catch {
      return false;
    }
    try {
      this.dfuInfoCharacteristic = await this.dfuService.getCharacteristic(UUID.DFU_INFO);
      this.cb.onStatus('DFU: 找到 info Characteristic');
      this.dfuCallCharacteristic = await this.dfuService.getCharacteristic(UUID.DFU_CALL);
      this.cb.onStatus('DFU: 找到 call Characteristic');
      try {
        this.dfuBufferCharacteristic = await this.dfuService.getCharacteristic(UUID.DFU_BUFFER);
        this.cb.onStatus('DFU: 找到 buffer Characteristic');
      } catch {
        this.dfuBufferCharacteristic = null;
      }
      await this.dfuCallCharacteristic.startNotifications();
      this.notificationHandler = (ev) => this.onNotification(ev);
      this.dfuCallCharacteristic.addEventListener('characteristicvaluechanged', this.notificationHandler);
      await this.readInfo();
      return true;
    } catch {
      this.reset();
      return false;
    }
  }

  private onNotification(ev: Event): void {
    const target = ev.target as BluetoothRemoteGATTCharacteristic;
    const value = target.value as DataView;
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (this.pendingResponse) {
      const { resolve } = this.pendingResponse;
      this.pendingResponse = null;
      resolve(bytes);
      return;
    }
    this.cb.onStatus(bytes.length > 0 ? `DFU: 0x${bytes[0].toString(16)}` : 'DFU: [empty]');
  }

  /** 写 CALL 特征，可选等待响应 */
  private async v(opcode: number, data: number[] = [], expectResponse = true, timeout = DFU_TIMEOUT): Promise<Uint8Array | null> {
    if (!this.dfuCallCharacteristic) throw new Error('DFU call characteristic not available');
    const frame = new Uint8Array([opcode, 0, ...data]);
    if (!expectResponse) {
      await this.dfuCallCharacteristic.writeValueWithoutResponse(frame);
      return null;
    }
    if (this.pendingResponse) throw new Error('DFU command already pending');
    const promise = new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingResponse) this.pendingResponse = null;
        reject(new Error('DFU response timeout'));
      }, timeout);
      this.pendingResponse = {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
    });
    await this.dfuCallCharacteristic.writeValueWithResponse(frame);
    return promise;
  }

  private async readInfo(): Promise<DfuInfo | null> {
    if (!this.dfuInfoCharacteristic) return null;
    const value = await this.dfuInfoCharacteristic.readValue();
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (bytes.length < 12) return null;
    const info: DfuInfo = {
      dfuVersion: bytes[0],
      pageSize: 1 << bytes[1],
      pageCount: bytes[2] | (bytes[3] << 8),
      chip: chipName(bytes.slice(4, 8)),
      appStartPage: bytes[8] | (bytes[9] << 8),
      appPages: bytes[10] | (bytes[11] << 8),
      bleMtuSize: bytes.length > 12 ? bytes[12] | (bytes[13] << 8) : 23,
    };
    this.dfuInfoData = info;
    const flashKb = Math.round((info.pageSize * info.pageCount) / 1024);
    this.cb.onStatus(`DFU Info: v${info.dfuVersion} | Chip: ${info.chip} | Flash: ${flashKb}KB | MTU: ${info.bleMtuSize}`);
    return info;
  }

  /** 擦除页（带响应，返回 0 成功） */
  private async erasePage(page: number): Promise<void> {
    const resp = await this.v(DFU_CMD.ERASE_PAGE, le16(page), true);
    const result = resp ? resp[0] : 255;
    if (result !== 0) throw new Error(`erase page ${page} failed: 0x${result.toString(16)}`);
  }

  /** 写页数据 + 提交页 */
  private async writePageData(page: number, pageData: Uint8Array, pageSize: number, onProgress?: (done: number) => void): Promise<void> {
    const mtu = this.dfuInfoData ? (this.dfuInfoData.bleMtuSize || 23) - 3 : 20;
    let interleaved = 10;
    if (this.dfuBufferCharacteristic) {
      for (let i = 0; i < pageData.length; i += mtu) {
        const chunk = pageData.slice(i, i + mtu);
        if (interleaved > 0 && i + mtu < pageData.length) {
          interleaved--;
          await this.dfuBufferCharacteristic.writeValueWithoutResponse(chunk);
        } else {
          await this.dfuBufferCharacteristic.writeValueWithResponse(chunk);
          interleaved = 10;
        }
        onProgress?.(i + chunk.length);
      }
    } else {
      for (let i = 0; i < pageData.length; i += 16) {
        const chunk = pageData.slice(i, i + 16);
        await this.v(DFU_CMD.ADD_BUFFER, [0, 0, ...chunk], false);
        onProgress?.(i + chunk.length);
      }
    }
    const size = pageSize / 4;
    const resp = await this.v(DFU_CMD.WRITE_PAGE, [...le16(page), ...le16(size)], true, DFU_TIMEOUT * 2);
    const result = resp ? resp[0] : 255;
    if (result !== 0) throw new Error(`write page ${page} failed: 0x${result.toString(16)}`);
  }

  /** 重启（退出 DFU） */
  async resetChip(): Promise<void> {
    try {
      await this.v(DFU_CMD.RESET, [], false);
    } catch {
      // 忽略
    }
  }

  /** 开始固件升级 */
  async start(): Promise<void> {
    const input = document.querySelector<HTMLInputElement>('#dfu-file');
    const files = input?.files;
    if (!files || files.length === 0) {
      await this.cb.onAlert('请选择固件文件（.bin）。', '提示');
      return;
    }
    const confirmed = await this.cb.onConfirm(
      '即将升级固件，升级期间请不要做任何操作，如果升级失败可多重试几次。是否继续？',
      '升级确认',
    );
    if (!confirmed) return;
    try {
      const firmware = new Uint8Array(await files[0].arrayBuffer());
      await this.upgrade(firmware);
    } catch (e) {
      console.error(e);
      const msg = `DFU 失败: ${(e as Error).message || e}`;
      this.cb.onStatus(msg);
      await this.cb.onAlert(msg, '提示');
    }
  }

  private async upgrade(firmware: Uint8Array): Promise<void> {
    if (!firmware) throw new Error('No firmware data');
    if (!this.dfuInfoData) await this.readInfo();
    if (!this.dfuInfoData) throw new Error('DFU info unavailable');
    const info = this.dfuInfoData;
    const totalBytes = info.pageSize * info.pageCount;
    if (firmware.length === 0) throw new Error('DFU: [empty]');
    if (firmware.length > totalBytes) throw new Error('Firmware is too large for application area');
    const pageCount = Math.ceil(firmware.length / info.pageSize);
    const padded = new Uint8Array(pageCount * info.pageSize);
    padded.fill(0xff);
    padded.set(firmware, 0);
    this.cb.onStatus('升级中...');
    this.cb.onProgress(0);
    await this.erasePage(info.appStartPage);
    for (let page = 1; page < pageCount; page++) {
      const p = info.appStartPage + page;
      const data = padded.slice(page * info.pageSize, (page + 1) * info.pageSize);
      await this.erasePage(p);
      await this.writePageData(p, data, info.pageSize, (done) => {
        const pct = ((page - 1) * info.pageSize + done) / (pageCount * info.pageSize) * 100;
        this.cb.onProgress(pct);
        this.cb.onStatus(`升级中 ${pct.toFixed(2)}%...`);
      });
    }
    // 首页（引导）最后写
    await this.writePageData(info.appStartPage, padded.slice(0, info.pageSize), info.pageSize, (done) => {
      const pct = ((pageCount - 1) * info.pageSize + done) / (pageCount * info.pageSize) * 100;
      this.cb.onProgress(pct);
      this.cb.onStatus(`升级中 ${pct.toFixed(2)}%...`);
    });
    await this.resetChip();
    this.cb.onStatus('升级完成!');
    await this.cb.onAlert('DFU 升级完成，请等待设备重启。');
  }

  reset(): void {
    this.dfuService = null;
    this.dfuInfoCharacteristic = null;
    this.dfuCallCharacteristic = null;
    this.dfuBufferCharacteristic = null;
    this.dfuInfoData = null;
    this.pendingResponse = null;
  }
}
