/**
 * 屏幕驱动型号表（34 种）与画布尺寸表
 * 依据 epdiy.cn 上位机提取（reference/epdiy_app.js）
 */

export type ColorMode = 'BW' | 'BWR' | 'BWRY' | 'SPECTRA6' | '4G' | '16G';

export interface ScreenModel {
  /** 驱动 ID（十六进制字符串，如 "01"） */
  value: string;
  /** 颜色模式 */
  color: ColorMode;
  /** 画布尺寸 "宽_高" */
  size: string;
  /** 显示名 */
  label: string;
}

/** 驱动选择表（与原站一致） */
export const SCREEN_MODELS: ScreenModel[] = [
  { value: '13', color: 'BWRY', size: '3.98_768_552', label: '3.98寸A0(四色,JD79665)' },
  { value: '14', color: 'BWRY', size: '3.98_768_552', label: '3.98寸A1(四色,JD79665)' },
  { value: '01', color: 'BW', size: '4.2_400_300', label: '4.2寸(黑白,UC8176)' },
  { value: '03', color: 'BWR', size: '4.2_400_300', label: '4.2寸(三色,UC8176)' },
  { value: '04', color: 'BW', size: '4.2_400_300', label: '4.2寸(黑白,SSD1619)' },
  { value: '02', color: 'BWR', size: '4.2_400_300', label: '4.2寸(三色,SSD1619)' },
  { value: '17', color: 'BW', size: '4.2_400_300', label: '4.2寸(黑白,SSD1683)' },
  { value: '16', color: 'BWR', size: '4.2_400_300', label: '4.2寸(三色,SSD1683)' },
  { value: '05', color: 'BWRY', size: '4.2_400_300', label: '4.2寸(四色,JD79668)' },
  { value: '28', color: 'BW', size: '5.81_720_256', label: '5.81寸(黑白,龙亭)' },
  { value: '29', color: 'BWR', size: '5.81_720_256', label: '5.81寸(三色,龙亭)' },
  { value: '1e', color: 'BW', size: '5.83_600_448', label: '5.83寸低分(黑白,UC8159)' },
  { value: '1d', color: 'BWR', size: '5.83_600_448', label: '5.83寸低分(三色,UC8159)' },
  { value: '19', color: 'BW', size: '5.83_648_480', label: '5.83寸(黑白,UC8179)' },
  { value: '18', color: 'BWR', size: '5.83_648_480', label: '5.83寸(三色,UC8179)' },
  { value: '0f', color: 'BW', size: '5.83_648_480', label: '5.83寸(黑白,JD79686)' },
  { value: '0e', color: 'BWR', size: '5.83_648_480', label: '5.83寸(三色,JD79686)' },
  { value: '0d', color: 'BWRY', size: '5.83_648_480', label: '5.83寸(四色,JD79665)' },
  { value: '2a', color: 'BW', size: '7.4_800_480', label: '7.4寸(黑白,龙亭)' },
  { value: '2b', color: 'BWR', size: '7.4_800_480', label: '7.4寸(三色,龙亭)' },
  { value: '06', color: 'BW', size: '7.5_800_480', label: '7.5寸(黑白,UC8179)' },
  { value: '07', color: 'BWR', size: '7.5_800_480', label: '7.5寸(三色,UC8179)' },
  { value: '0c', color: 'BWRY', size: '7.5_800_480', label: '7.5寸(四色,JD79665)' },
  { value: '08', color: 'BW', size: '7.5_640_384', label: '7.5寸低分(黑白,UC8159)' },
  { value: '09', color: 'BWR', size: '7.5_640_384', label: '7.5寸低分(三色,UC8159)' },
  { value: '0a', color: 'BW', size: '7.5_880_528', label: '7.5寸HD(黑白,SSD1677)' },
  { value: '0b', color: 'BWR', size: '7.5_880_528', label: '7.5寸HD(三色,SSD1677)' },
  { value: '1a', color: 'BWRY', size: '9.7_960_672', label: '9.7寸(四色,SSD2677)' },
  { value: '1b', color: 'BWRY', size: '9.7_960_672', label: '9.7寸(四色,SSD2677,LUT)' },
  { value: '11', color: 'BWR', size: '10.2_960_640', label: '10.2寸(三色,SSD1677)' },
  { value: '12', color: 'BW', size: '10.2_960_640', label: '10.2寸(黑白,SSD1677)' },
  { value: '10', color: 'BWRY', size: '10.2_960_640', label: '10.2寸(四色,SSD2677)' },
  { value: '1c', color: 'BWRY', size: '10.2_960_640', label: '10.2寸(四色,SSD2677,LUT)' },
  { value: '15', color: 'SPECTRA6', size: '7.3E6_800_480', label: '7.3寸(六色,Spectra 6)' },
];

export interface CanvasSizeDef {
  name: string;
  width: number;
  height: number;
  /** 图像旋转角度（竖屏屏幕） */
  rotate?: number;
}

/** 画布尺寸表（与原站 mi 数组一致，经 vm 解码验证） */
export const CANVAS_SIZES: CanvasSizeDef[] = [
  { name: '1.54_152_152', width: 152, height: 152 },
  { name: '1.54_200_200', width: 200, height: 200 },
  { name: '2.13_212_104', width: 212, height: 104, rotate: 270 },
  { name: '2.13_250_122', width: 250, height: 122, rotate: 270 },
  { name: '2.13_250_128', width: 250, height: 128, rotate: 270 },
  { name: '2.66_296_152', width: 296, height: 152, rotate: 270 },
  { name: '2.66_360_184', width: 360, height: 184, rotate: 270 },
  { name: '2.9_296_128', width: 296, height: 128, rotate: 270 },
  { name: '2.9_384_168', width: 384, height: 168, rotate: 270 },
  { name: '3.5_384_184', width: 384, height: 184, rotate: 270 },
  { name: '3.5_360_600', width: 360, height: 600 },
  { name: '3.7_416_240', width: 416, height: 240, rotate: 270 },
  { name: '3.7_480_280', width: 480, height: 280, rotate: 270 },
  { name: '3.97_800_480', width: 800, height: 480 },
  { name: '3.98_768_552', width: 768, height: 552 },
  { name: '4.2_400_300', width: 400, height: 300 },
  { name: '5.79_792_272', width: 792, height: 272 },
  { name: '5.81_720_256', width: 720, height: 256, rotate: 270 },
  { name: '5.83_600_448', width: 600, height: 448 },
  { name: '5.83_648_480', width: 648, height: 480 },
  { name: '7.4_800_480', width: 800, height: 480, rotate: 270 },
  { name: '7.5_640_384', width: 640, height: 384 },
  { name: '7.5_800_480', width: 800, height: 480 },
  { name: '7.5_880_528', width: 880, height: 528 },
  { name: '9.7_960_672', width: 960, height: 672 },
  { name: '10.2_960_640', width: 960, height: 640 },
  { name: '10.85_1360_480', width: 1360, height: 480 },
  { name: '11.6_960_640', width: 960, height: 640 },
  { name: '4.0E6_600_400', width: 600, height: 400 },
  { name: '7.3E6_800_480', width: 800, height: 480 },
];

/** 从驱动 ID 找屏幕型号 */
export function findScreenByValue(value: string): ScreenModel | undefined {
  return SCREEN_MODELS.find((m) => m.value === value.toLowerCase());
}

/** 从画布尺寸名找定义 */
export function findCanvasSize(name: string): CanvasSizeDef | undefined {
  return CANVAS_SIZES.find((c) => c.name === name);
}

/** 从驱动 ID 找屏幕型号（供连接后自动识别） */
export function findModelByDriver(driver: string): ScreenModel | undefined {
  return SCREEN_MODELS.find((m) => m.value === driver.toLowerCase());
}
