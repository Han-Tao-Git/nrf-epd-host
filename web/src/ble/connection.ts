/**
 * 蓝牙连接管理器（Web Bluetooth）
 * 等价移植自 epdiy.cn 上位机：连接、通知分发、上行协议解析、图片回传装配
 */
import {
  UUID,
  DEVICE_NAME_PREFIX,
  CMD,
  PRE_SID_CMDS,
  DEFAULT_MTU,
  DEFAULT_INTERLEAVED,
} from '../protocol/constants';
import { RleStreamDecoder, rleChunks } from '../image/rle';
import { unpackImageData, packImageData } from '../image/encode';
import { mirrorRows, reorderRows, rotateImage } from '../image/special';

export interface DeviceCapabilities {
  version: string | null;
  chip: string;
  slotSupported: boolean;
  clockEnable: boolean;
  dfuSupported: boolean;
  a0Fix: boolean;
  rleSupport: boolean;
  mtu: number;
  batteryMv: number | null;
  slotsCount: number;
  slotsUsedMask: number;
  slotsSelected: number;
}

export interface DeviceConfig {
  pins: string;
  driver: string;
  slot?: number;
}

export interface ImagePreview {
  slot: number;
  width: number;
  height: number;
  colors: string;
  dataUrl: string;
  loading: boolean;
  total: number;
  received: number;
}

export interface BleCallbacks {
  onLog: (text: string, dir?: string) => void;
  onStatus: (text: string) => void;
  onVersion: (version: string | null, slotSupported: boolean, chip: string) => void;
  onBattery: (mv: number | null) => void;
  onSlots: (count: number, usedMask: number, selected?: number) => void;
  onCapabilities: (caps: Partial<DeviceCapabilities>) => void;
  onConfig: (cfg: DeviceConfig) => void;
  onImagePreview: (p: ImagePreview) => void;
  onDisconnected: () => void;
  onSidReceived: (sid: string) => void;
  /** 检测到 DFU 服务（DFU 模式设备） */
  onDfuDetected?: () => void;
  /** EPD 服务连接成功 */
  onConnected?: () => void;
  /** 连接请求失败（含浏览器不支持等） */
  onConnectError?: (message: string) => void;
}

const hex = (arr: Uint8Array): string => Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');

const IMG_COLOR_MODES = ['BW', 'BWR', 'BWRY', 'SPECTRA6', 'ACEP7'];

export class BleConnection {
  device: BluetoothDevice | null = null;
  gattServer: BluetoothRemoteGATTServer | null = null;
  private epdChar: BluetoothRemoteGATTCharacteristic | null = null;
  private infoChar: BluetoothRemoteGATTCharacteristic | null = null;

  mtu = DEFAULT_MTU;
  interleavedCount = DEFAULT_INTERLEAVED;

  private msgIndex = 0;
  private sidValid = false;
  private checkSid = false;
  private sid = '';

  // 上行图片分块装配状态
  private imgHeader: { slot: number; width: number; height: number; dataSize: number; colors: string } | null = null;
  private imgBuffer: Uint8Array | null = null;
  private imgReceived = 0;
  private rleDecoder: RleStreamDecoder | null = null;
  private chunkBuf: Uint8Array | null = null;
  private chunkSize = 0;
  private chunkOffset = 0;
  private chunkIsFirst = false;
  private chunkRle = false;
  private lastRleOutputPos = 0;
  /** RLE 模式已接收输入字节数 */
  private feedBytes = 0;

  private caps: DeviceCapabilities = {
    version: null,
    chip: 'nrf5',
    slotSupported: false,
    clockEnable: false,
    dfuSupported: false,
    a0Fix: false,
    rleSupport: false,
    mtu: DEFAULT_MTU,
    batteryMv: null,
    slotsCount: 0,
    slotsUsedMask: 0,
    slotsSelected: -1,
  };

  private disconnectedHandler: (() => void) | null = null;
  private notificationHandler: ((ev: Event) => void) | null = null;

  /** DFU 服务检测器（由上层注入 DfuManager.attachServer） */
  dfuDetector: ((server: BluetoothRemoteGATTServer) => Promise<boolean>) | null = null;

  constructor(private cb: BleCallbacks) {}

  get isConnected(): boolean {
    return this.gattServer !== null && this.gattServer.connected;
  }

  get capabilities(): DeviceCapabilities {
    return this.caps;
  }

  /** 发送命令帧 [cmd, ...data] */
  async write(cmd: number, data?: string | Uint8Array | number[], withResponse = true): Promise<boolean> {
    const char = this.epdChar;
    if (!char) {
      this.cb.onLog('服务不可用，请检查蓝牙连接', '⚠️');
      return false;
    }
    if (this.checkSid && !this.sidValid && !PRE_SID_CMDS.includes(cmd)) {
      this.cb.onLog('未检测到适配固件，请重新连接设备。', '⚠️');
      if (this.gattServer?.connected) void this.gattServer.disconnect();
      return false;
    }
    const payload: number[] = [cmd];
    if (data) {
      if (typeof data === 'string') {
        const bytes = hexToBytes(data);
        payload.push(...Array.from(bytes));
      } else {
        payload.push(...Array.from(data));
      }
    }
    this.cb.onLog(hex(new Uint8Array(payload)), '⇑');
    try {
      if (withResponse) {
        await char.writeValueWithResponse(Uint8Array.from(payload));
      } else {
        await char.writeValueWithoutResponse(Uint8Array.from(payload));
      }
      return true;
    } catch (e) {
      console.error(e);
      this.cb.onLog(`write: ${(e as Error).message}`, '⚠️');
      return false;
    }
  }

  async connect(namePrefix?: string): Promise<boolean> {
    try {
      const services: BluetoothServiceUUID[] = [UUID.EPD_SERVICE, UUID.DFU_SERVICE];
      const options: RequestDeviceOptions = namePrefix
        ? { filters: [{ namePrefix }], optionalServices: services }
        : { acceptAllDevices: true, optionalServices: services };
      this.device = await navigator.bluetooth.requestDevice(options);
      this.disconnectedHandler = () => this.onGattDisconnected();
      this.device.addEventListener('gattserverdisconnected', this.disconnectedHandler);
      setTimeout(() => void this.attach(), 300);
      return true;
    } catch (e) {
      console.error(e);
      const err = e as DOMException;
      this.cb.onLog(`requestDevice: ${err.message}`, '⚠️');
      let hint = '';
      if (err.name === 'NotFoundError') {
        hint = '未找到设备：请确认墨水屏已开机且靠近电脑，或尝试开启"名称过滤"后重新扫描。';
      } else if (err.name === 'SecurityError') {
        hint = '浏览器拒绝了蓝牙请求：请确认当前页面为 localhost 或 HTTPS，并允许蓝牙权限。';
      } else if (err.name === 'NotSupportedError' || !navigator.bluetooth) {
        hint = '当前浏览器不支持 Web Bluetooth！请使用 Chrome 或 Edge 浏览器打开本页面（电脑/Android），iOS 请使用 Bluefy。';
      } else if (err.name === 'NetworkError') {
        hint = '蓝牙连接失败：请确认设备蓝牙已开启、距离足够近，并重试。';
      } else {
        hint = `连接失败：${err.message}`;
      }
      this.cb.onConnectError?.(hint);
      this.cb.onStatus(hint);
      return false;
    }
  }

  async reconnect(): Promise<void> {
    if (this.isConnected) {
      await this.gattServer?.disconnect();
    }
    this.resetState();
    this.cb.onStatus('正在重连');
    setTimeout(() => void this.attach(), 300);
  }

  async disconnect(): Promise<void> {
    if (this.isConnected) {
      await this.gattServer?.disconnect();
    }
  }

  private async attach(): Promise<void> {
    const device = this.device;
    if (!device || this.epdChar) return;
    try {
      this.cb.onStatus(`正在连接: ${device.name || '未知设备'}`);
      this.gattServer = await device.gatt!.connect();
      this.cb.onStatus('  找到 GATT Server');

      // 检测 DFU 服务（DFU 模式设备，蓝牙名通常为 NRF-DFU）
      if (this.dfuDetector) {
        try {
          const dfuOk = await this.dfuDetector(this.gattServer);
          if (dfuOk) {
            this.cb.onDfuDetected?.();
            return;
          }
        } catch {
          // DFU 服务不存在，继续正常流程
        }
      }

      const service = await this.gattServer.getPrimaryService(UUID.EPD_SERVICE);
      this.cb.onStatus('  找到 EPD Service');
      this.epdChar = await service.getCharacteristic(UUID.EPD_CHAR);
      this.cb.onStatus('  找到 Characteristic');

      // 读取固件版本
      try {
        this.infoChar = await service.getCharacteristic(UUID.EPD_INFO_CHAR);
        const value = await this.infoChar.readValue();
        if (value.byteLength > 1) {
          const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          const text = new TextDecoder().decode(bytes).replace(/\0+$/, '');
          this.cb.onLog(`固件版本: ${text}`);
          const slotSupported = text.endsWith('-s');
          const chip = text.split('-')[1]?.toLowerCase() || 'nrf5';
          this.caps.version = text;
          this.caps.slotSupported = slotSupported;
          this.caps.chip = chip;
          this.cb.onVersion(text, slotSupported, chip);
        } else {
          const v = value.getUint8(0);
          this.cb.onLog(`固件版本: 0x${v.toString(16)}`);
          this.caps.version = `0x${v.toString(16)}`;
          this.caps.slotSupported = false;
          this.caps.chip = 'nrf5';
          this.cb.onVersion(this.caps.version, false, 'nrf5');
        }
      } catch (e) {
        console.error(e);
      }

      // 启动通知
      try {
        await this.epdChar.startNotifications();
        this.notificationHandler = (ev) => this.onNotification(ev);
        this.epdChar.addEventListener('characteristicvaluechanged', this.notificationHandler);
      } catch (e) {
        console.error(e);
        this.cb.onLog(`startNotifications: ${(e as Error).message}`, '⚠️');
      }

      // 5 秒后开启 SID 检查
      setTimeout(() => {
        this.checkSid = true;
      }, 5000);

      await this.write(CMD.INIT);
      this.cb.onConnected?.();
    } catch (e) {
      console.error(e);
      this.cb.onLog(`connect: ${(e as Error).message}`, '⚠️');
      this.onGattDisconnected();
    }
  }

  private onGattDisconnected(): void {
    this.resetState();
    this.cb.onLog('已断开连接.');
    this.cb.onStatus('蓝牙连接已断开');
    this.cb.onDisconnected();
  }

  private resetState(): void {
    this.gattServer = null;
    this.epdChar = null;
    this.infoChar = null;
    this.msgIndex = 0;
    this.sidValid = false;
    this.checkSid = false;
    this.imgHeader = null;
    this.imgBuffer = null;
    this.imgReceived = 0;
    this.rleDecoder = null;
    this.chunkBuf = null;
    this.chunkSize = 0;
    this.chunkOffset = 0;
    this.chunkIsFirst = false;
    this.chunkRle = false;
    this.lastRleOutputPos = 0;
    this.feedBytes = 0;
    this.caps = {
      version: null,
      chip: 'nrf5',
      slotSupported: false,
      clockEnable: false,
      dfuSupported: false,
      a0Fix: false,
      rleSupport: false,
      mtu: DEFAULT_MTU,
      batteryMv: null,
      slotsCount: 0,
      slotsUsedMask: 0,
      slotsSelected: -1,
    };
  }

  /** 上行通知处理 */
  private onNotification(ev: Event): void {
    const target = ev.target as BluetoothRemoteGATTCharacteristic;
    const value = target.value as DataView;
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    const index = this.msgIndex++;

    // 分块接收进行中
    if (this.chunkBuf !== null || this.rleDecoder !== null) {
      this.feedChunk(bytes, index);
      return;
    }

    // 尝试解析头部文本（chunk= 头）
    const head = new TextDecoder().decode(bytes.slice(0, Math.min(bytes.length, 48)));
    const m = head.match(/^chunk=(\d+) len=(\d+)( rle=\d+)?/);
    if (m) {
      this.chunkSize = parseInt(m[2], 10);
      this.chunkIsFirst = index === 0;
      this.chunkRle = m[3] === ' rle=1';
      this.chunkOffset = 0;
      this.lastRleOutputPos = 0;
      this.feedBytes = 0;
      if (this.chunkRle && this.imgHeader) {
        this.rleDecoder = new RleStreamDecoder(this.imgHeader.dataSize);
        this.chunkBuf = null;
      } else {
        this.chunkBuf = new Uint8Array(this.chunkSize);
        this.rleDecoder = null;
      }
      return;
    }

    void this.handleData(bytes, index === 0);
  }

  /** 分块数据拼接（等价于原站 Rn 中分块处理逻辑） */
  private feedChunk(bytes: Uint8Array, index: number): void {
    if (this.rleDecoder) {
      // RLE 流式解压：按输入字节累计判定一块结束
      this.rleDecoder.feed(bytes);
      this.feedBytes += bytes.length;
      const header = this.imgHeader;
      const out = this.rleDecoder.getDecompressed();
      const delta = this.rleDecoder.outputPos_ - this.lastRleOutputPos;
      if (delta > 0 && header && this.imgBuffer) {
        this.imgBuffer.set(out.subarray(this.lastRleOutputPos, this.rleDecoder.outputPos_), this.imgReceived);
        this.imgReceived += delta;
        this.lastRleOutputPos = this.rleDecoder.outputPos_;
        this.cb.onImagePreview({
          slot: header.slot,
          width: header.width,
          height: header.height,
          colors: header.colors,
          dataUrl: '',
          loading: true,
          total: header.dataSize,
          received: this.imgReceived,
        });
      }
      if (this.feedBytes >= this.chunkSize) {
        const dec = this.rleDecoder;
        this.rleDecoder = null;
        this.feedBytes = 0;
        if (header && this.imgBuffer) {
          if (this.imgReceived >= header.dataSize) {
            const buf = this.imgBuffer;
            this.imgBuffer = null;
            this.imgReceived = 0;
            void this.handleData(buf, this.chunkIsFirst);
          }
          // 未收满：等待下一块
        } else {
          void this.handleData(dec.getDecompressed(), this.chunkIsFirst);
        }
      }
      void index;
      return;
    }
    // 非 RLE：按 chunkSize 拼接
    const buf = this.chunkBuf;
    if (!buf) return;
    const take = Math.min(bytes.length, this.chunkSize - this.chunkOffset);
    buf.set(bytes.slice(0, take), this.chunkOffset);
    this.chunkOffset += take;
    const header = this.imgHeader;
    if (header && this.imgBuffer) {
      this.imgBuffer.set(bytes.slice(0, take), this.imgReceived);
      this.imgReceived += take;
      this.cb.onImagePreview({
        slot: header.slot,
        width: header.width,
        height: header.height,
        colors: header.colors,
        dataUrl: '',
        loading: true,
        total: header.dataSize,
        received: this.imgReceived,
      });
    }
    if (this.chunkOffset >= this.chunkSize) {
      const data = buf;
      this.chunkBuf = null;
      this.chunkOffset = 0;
      if (header && this.imgBuffer) {
        // 图片数据：收满才渲染，否则丢弃本块等待后续
        if (this.imgReceived >= header.dataSize) {
          const full = this.imgBuffer;
          this.imgBuffer = null;
          this.imgReceived = 0;
          void this.handleData(full, this.chunkIsFirst);
        }
      } else {
        // 配置/文本块：直接处理
        void this.handleData(data, this.chunkIsFirst);
      }
    }
  }

  /** 处理一块完整数据（首块=配置回传） */
  private async handleData(data: Uint8Array, isFirst: boolean): Promise<void> {
    const header = this.imgHeader;
    if (header) {
      this.imgHeader = null;
      this.renderImage(data, header);
      return;
    }
    if (isFirst) {
      // 二进制配置回传：引脚 7B + 驱动 1B [+ 槽位 1B]
      if (data.length >= 8) {
        let pins = hex(data.slice(0, 7));
        if (data.length > 10) pins += hex(data.slice(10, 11));
        const driver = hex(data.slice(7, 8));
        const slot = data.length > 13 ? data[13] : undefined;
        this.cb.onConfig({ pins, driver, slot });
      }
      return;
    }
    // 文本消息
    const text = new TextDecoder().decode(data);
    if (text.startsWith('mtu=') && text.length > 4) {
      const parts = text.substring(4).split(' ');
      const mtu = parseInt(parts[0], 10);
      if (!Number.isNaN(mtu) && mtu > 0) {
        this.mtu = mtu;
        this.caps.mtu = mtu;
        this.cb.onCapabilities({ mtu });
      }
      if (parts.length > 1 && parts[1].startsWith('rle=')) {
        const rle = parts[1].substring(4) === '1';
        this.caps.rleSupport = rle;
        this.cb.onCapabilities({ rleSupport: rle });
      }
    } else if (text.startsWith('t=') && text.length > 2) {
      const parts = text.substring(2).split(' ');
      const ts = parseInt(parts[0], 10);
      const localTs = ts + new Date().getTimezoneOffset() * 60;
      this.cb.onLog(`远端时间: ${new Date(localTs * 1000).toLocaleString()}`);
      if (parts.length > 1 && parts[1].startsWith('bat=')) {
        const mv = parseInt(parts[1].substring(4), 10);
        if (!Number.isNaN(mv) && mv > 0) {
          this.caps.batteryMv = mv;
          this.cb.onBattery(mv);
        }
      }
    } else if (text.startsWith('sid=') && text.length > 4) {
      const sid = text.substring(4);
      this.sid = sid;
      this.sidValid = true; // 本地版信任设备，跳过服务器鉴权
      this.cb.onSidReceived(sid);
    } else if (text.startsWith('clock_enable=') && text.length > 13) {
      const v = text.substring(13) === '1';
      this.caps.clockEnable = v;
      this.cb.onCapabilities({ clockEnable: v });
      if (!v) this.cb.onLog('提醒：此固件版本不支持时钟模式，已切换为刷新模式按钮。');
    } else if (text.startsWith('nrf_dfu=') && text.length > 8) {
      const v = text.substring(8) === '1';
      this.caps.dfuSupported = v;
      this.cb.onCapabilities({ dfuSupported: v });
    } else if (text.startsWith('a0_fix=') && text.length > 7) {
      const v = text.substring(7) === '1';
      this.caps.a0Fix = v;
      this.cb.onCapabilities({ a0Fix: v });
    } else if (text.startsWith('slots=') && text.length > 6) {
      const parts = text.substring(6).split(' ');
      const count = parseInt(parts[0], 10);
      const usedMask = parts.length > 1 ? parseInt(parts[1], 10) : 0;
      const selected = parts.length > 2 ? parseInt(parts[2], 10) : undefined;
      this.caps.slotsCount = count;
      this.caps.slotsUsedMask = usedMask;
      this.caps.slotsSelected = selected ?? -1;
      this.cb.onSlots(count, usedMask, selected);
    } else if (text.startsWith('img=') && text.length > 4) {
      const parts = text.substring(4).split(' ');
      if (parts.length >= 5) {
        this.imgHeader = {
          slot: parseInt(parts[0], 10),
          width: parseInt(parts[1], 10),
          height: parseInt(parts[2], 10),
          dataSize: parseInt(parts[3], 10),
          colors: IMG_COLOR_MODES[parseInt(parts[4], 10)] || parts[4],
        };
        this.imgBuffer = new Uint8Array(this.imgHeader.dataSize);
        this.imgReceived = 0;
      }
    } else {
      this.cb.onLog(text, '⇓');
    }
  }

  /** 渲染回传图片为预览 */
  private renderImage(data: Uint8Array, header: { slot: number; width: number; height: number; dataSize: number; colors: string }): void {
    const canvas = document.createElement('canvas');
    let width = header.width;
    const height = header.height;
    canvas.width = width;
    canvas.height = height;
    if (width === 128 && height === 250 && this.caps.chip !== '4f') {
      width = 122; // 特殊屏宽修正
      canvas.width = width;
    }
    let pixels = data;
    if (header.colors === 'BWR' && this.caps.chip === '4e') {
      const half = pixels.length / 2;
      const bw = mirrorRows(pixels.slice(0, half), width, height);
      const red = mirrorRows(pixels.slice(half), width, height);
      pixels = new Uint8Array([...bw, ...red]);
    }
    if (header.colors === 'BWRY' && this.caps.chip === '13' && !this.caps.a0Fix) {
      pixels = reorderRows(pixels, width, height, true);
    }
    let img = unpackImageData(pixels, width, height, header.colors);
    if (width < height) {
      img = rotateImage(img, this.caps.chip === '4e' ? 270 : 90);
      const tmp = width;
      width = height;
      canvas.width = width;
      canvas.height = tmp;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(img, 0, 0);
      this.cb.onImagePreview({
        slot: header.slot,
        width: canvas.width,
        height: canvas.height,
        colors: header.colors,
        dataUrl: canvas.toDataURL(),
        loading: false,
        total: header.dataSize,
        received: data.length,
      });
    }
  }

  /**
   * 发送图片数据（分块 + 交错流控），返回失败块数
   * @param packed 打包后的像素数据（单通道）
   * @param mode 通道：bw=黑白 / red=红色
   * @param slotMode 是否上传到槽位（启用 RLE 压缩与槽位 flags）
   * @param onProgress 进度回调(已发块数)
   * @param onStatus 状态文本回调
   */
  async sendImageData(
    packed: Uint8Array,
    mode: 'bw' | 'red',
    slotMode: boolean,
    onProgress: (done: number, total: number, compressed: boolean) => void,
    onStatus: (t: string) => void,
  ): Promise<{ failed: number; compressedSize: number }> {
    const chunkSize = this.mtu - 2;
    let interleaved = this.interleavedCount || 10;
    let failed = 0;
    let compressedSize = packed.length;
    const label = mode === 'bw' ? '数据块' : '红色块';

    // 槽位模式：RLE 压缩并按块切分
    let chunks: Uint8Array[] | null = null;
    if (slotMode) {
      const encoded = rleChunks(packed, chunkSize);
      const encSize = encoded.reduce((a, b) => a + b.length, 0);
      if (encSize < packed.length) {
        chunks = encoded;
        compressedSize = encSize;
      }
    }
    const total = chunks ? chunks.length : Math.ceil(packed.length / chunkSize);

    for (let i = 0; i < total; i++) {
      let chunk: Uint8Array;
      if (chunks) {
        chunk = chunks[i];
      } else {
        const start = i * chunkSize;
        chunk = packed.slice(start, start + chunkSize);
      }
      let flags: number;
      if (slotMode) {
        flags = (mode === 'bw' ? 0 : 1) | (i === 0 ? 2 : 0) | (chunks ? 4 : 0);
      } else {
        flags = (mode === 'bw' ? 15 : 0) | (i === 0 ? 0 : 240);
      }
      const ok = await this.write(CMD.WRITE_IMG, [flags, ...chunk], interleaved <= 0);
      if (!ok) failed++;
      if (interleaved > 0) interleaved--;
      else interleaved = this.interleavedCount || 10;
      onProgress(i + 1, total, !!chunks);
      onStatus(`${label}: ${i + 1}/${total}`);
    }
    return { failed, compressedSize };
  }
}

function hexToBytes(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16));
  return new Uint8Array(out);
}

export { DEVICE_NAME_PREFIX };
export { packImageData };
