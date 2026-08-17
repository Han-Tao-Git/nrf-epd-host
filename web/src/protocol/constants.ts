/**
 * NRF_EPD 墨水屏蓝牙协议常量
 * 依据对 epdiy.cn 上位机逆向分析提取（reference/epdiy_app.js）
 */

/** BLE 服务与特征 UUID */
export const UUID = {
  /** EPD 服务 */
  EPD_SERVICE: '62750001-d828-918d-fb46-b6c11c675aec',
  /** 写入 + 通知（双向数据通道） */
  EPD_CHAR: '62750002-d828-918d-fb46-b6c11c675aec',
  /** 只读：固件版本 */
  EPD_INFO_CHAR: '62750003-d828-918d-fb46-b6c11c675aec',
  /** DFU 服务 */
  DFU_SERVICE: '67fc0001-83ae-f58c-f84b-ba72efb822f4',
  /** DFU 信息特征 */
  DFU_INFO: '67fc0002-83ae-f58c-f84b-ba72efb822f4',
  /** DFU 命令特征（带响应） */
  DFU_CALL: '67fc0003-83ae-f58c-f84b-ba72efb822f4',
  /** DFU 数据缓冲特征（无响应写入） */
  DFU_BUFFER: '67fc0004-83ae-f58c-f84b-ba72efb822f4',
} as const;

/** 设备蓝牙名称前缀 */
export const DEVICE_NAME_PREFIX = 'NRF_EPD_';

/** DFU 模式设备名 */
export const DFU_DEVICE_NAME = 'NRF-DFU';

/** 下行命令 */
export const CMD = {
  SET_PINS: 0,
  INIT: 1,
  CLEAR: 2,
  SEND_CMD: 3,
  SEND_DATA: 4,
  REFRESH: 5,
  SLEEP: 6,
  /** 设置时间/模式：32 [ts 4B BE, tz, mode] */
  SET_TIME: 32,
  /** 星期开始：33 [0|1] */
  SET_WEEK_START: 33,
  /** 倒计时：34 首包 [0, ts4B, w, h, bitmap] / 续包 [1, data] / 清除 [255] */
  SET_COUNTDOWN: 34,
  /** 节假日：35 首包 [0, year2B, count, entries] / 续包 [1, data] / 清除 [255] */
  SET_HOLIDAYS: 35,
  /** 图片数据块：48 [flags, data] */
  WRITE_IMG: 48,
  /** 槽位：49 [0, slot] 选择存储 / [1, slot] 显示 */
  SET_SLOT: 49,
  /** 删除槽位：50 [slot] */
  FREE_SLOT: 50,
  /** 轮播：51 [间隔分钟 2B BE] */
  SET_SLIDE: 51,
  /** 请求槽位图片回传：52 [slot] */
  GET_IMAGE: 52,
  /** 设备配置：144 */
  SET_CONFIG: 144,
  /** 重启：145 */
  SYS_RESET: 145,
  /** 睡眠：146 */
  SYS_SLEEP: 146,
  /** 恢复出厂：153 */
  CFG_ERASE: 153,
} as const;

/**
 * 初始化期间（SID 校验前）允许发送的命令。
 * 设备在收到 SID 校验通过前只响应这些命令。
 */
export const PRE_SID_CMDS = [0, 1, 144, 145, 152, 153];

/** DFU 命令 opcode（CALL 特征，帧 = [opcode, 0, ...payload]） */
export const DFU_CMD = {
  RESET: 1,
  ERASE_PAGE: 2,
  WRITE_PAGE: 3,
  ADD_BUFFER: 4,
} as const;

/** 默认 ATT MTU（未收到 mtu= 通知前） */
export const DEFAULT_MTU = 20;

/** DFU 响应超时（ms） */
export const DFU_TIMEOUT = 2000;

/** 交错流控默认连续无响应写次数 */
export const DEFAULT_INTERLEAVED = 10;
