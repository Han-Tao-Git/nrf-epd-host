/**
 * 图片上传面板：画布编辑（画笔/橡皮擦/文字/模板）、裁剪、抖动、发送
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state';
import { useModal } from './Modal';
import { useCanvasEditor, EditorTool } from '../canvas/editor';
import { useCropManager } from '../canvas/crop';
import { CANVAS_SIZES, SCREEN_MODELS, findCanvasSize } from '../protocol/screens';
import { CMD } from '../protocol/constants';
import { adjustBrightness, adjustContrast } from '../image/palette';
import { applyDither } from '../image/dither';
import { packImageData, unpackImageData, exportCArray } from '../image/encode';
import { interleave2bpp, splitLongting, mirrorRows, reorderRows, rotateImage } from '../image/special';
import { TEMPLATES, findTemplate } from '../templates/defs';
import { renderTemplate, Vars } from '../templates/render';

const FONTS: { value: string; label: string }[] = [
  { value: 'Arial', label: 'Arial' },
  { value: 'sans-serif', label: 'Sans-serif' },
  { value: 'monospace', label: 'Monospace' },
  { value: 'SimSun', label: '宋体' },
  { value: 'SimHei', label: '黑体' },
  { value: 'Microsoft Yahei', label: '微软雅黑' },
  { value: 'Microsoft JhengHei', label: '微软正黑体' },
  { value: 'KaiTi', label: '楷体' },
  { value: 'NSimSun', label: '新宋体' },
  { value: 'FangSong', label: '仿宋' },
  { value: 'YouYuan', label: '幼圆' },
  { value: 'LiSu', label: '隶书' },
  { value: 'STHeiti', label: '华文黑体' },
  { value: 'STXihei', label: '华文细黑' },
  { value: 'STKaiti', label: '华文楷体' },
  { value: 'STSong', label: '华文宋体' },
  { value: 'STFangsong', label: '华文仿宋' },
  { value: 'STZhongsong', label: '华文中宋' },
  { value: 'STHupo', label: '华文琥珀' },
  { value: 'STXinwei', label: '华文新魏' },
  { value: 'STLiti', label: '华文隶书' },
  { value: 'STXingkai', label: '华文行楷' },
  { value: 'FZShuTi', label: '方正舒体' },
  { value: 'FZYaoti', label: '方正姚体' },
  { value: 'PingFang SC', label: '苹方' },
  { value: 'Source Han Sans CN', label: '思源黑体' },
  { value: 'Source Han Serif SC', label: '思源宋体' },
  { value: 'WenQuanYi Micro Hei', label: '文泉驿微米黑' },
];

const BRUSH_COLORS = [
  { value: '#000000', label: '黑色' },
  { value: '#FFFFFF', label: '白色' },
  { value: '#FF0000', label: '红色' },
  { value: '#FFFF00', label: '黄色' },
  { value: '#00FF00', label: '绿色' },
  { value: '#0000FF', label: '蓝色' },
];

export default function UploadPanel() {
  const app = useApp();
  const { showAlert, showConfirm } = useModal();
  const {
    debugMode,
    connected,
    sending,
    setSending,
    write,
    addLog,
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
    interleavedCount,
    epdDriver,
    slots,
    selectedSlot,
    setSelectedSlot,
    statusText,
    setStatusText,
    showStatus,
    setShowStatus,
    ble,
    rleSupport,
    a0FixEnabled,
    previewImage,
    setPreviewImage,
    slotSupported,
    chipType,
    isConnected,
  } = app;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const be = useCanvasEditor(canvasRef, ctxRef);
  const he = useCropManager(canvasRef, be.setCanvasTitle);
  const { canvasTitle, currentTool, undoDisabled, redoDisabled } = be;
  const cropMode = he.cropMode;

  const fileRef = useRef<HTMLInputElement>(null);
  const [hasImage, setHasImage] = useState(false);
  const [brushColor, setBrushColor] = useState('#000000');
  const [brushSize, setBrushSize] = useState(2);
  const [fontFamily, setFontFamily] = useState('Arial');
  const [fontSize, setFontSize] = useState(16);
  const [textInput, setTextInput] = useState('');
  const [textBold, setTextBold] = useState(false);
  const [textItalic, setTextItalic] = useState(false);
  // 模板状态
  const [templates] = useState(TEMPLATES);
  const [tmplName, setTmplName] = useState('');
  const [tmplVars, setTmplVars] = useState<Vars>({});
  const [tmplVarDefs, setTmplVarDefs] = useState<{ name: string; value: string; type?: string }[]>([]);
  const [tmplRendering, setTmplRendering] = useState(false);
  // 发送进度
  const [progress, setProgress] = useState(0);
  const [sendTotal, setSendTotal] = useState(0);
  const [compressedInfo, setCompressedInfo] = useState<{ step: string; compressed: number; original: number }[]>([]);

  const sizeDef = findCanvasSize(canvasSize);
  const busy = !isConnected() || sending;

  // 初始化画布（仅挂载时执行一次；be 每次渲染为新对象，不能作为依赖）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctxRef.current = ctx;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    be.init();
    be.onTextPlacedRef.current = () => setTextInput('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 画布尺寸变化
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return;
    const def = findCanvasSize(canvasSize);
    if (def && (canvas.width !== def.width || canvas.height !== def.height)) {
      canvas.width = def.width;
      canvas.height = def.height;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, def.width, def.height);
      be.updateTemplateSize(def.width, def.height);
      be.clearHistory();
      be.clearElements();
      be.saveToHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize]);

  /** 画布内容转图像数据（含亮度/对比度） */
  const getCanvasImageData = useCallback((): ImageData | null => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return null;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  }, []);

  /** 模拟屏幕效果预览（抖动+打包+解包） */
  const refreshPreview = useCallback(
    (base?: ImageData | null) => {
      const ctx = ctxRef.current;
      const canvas = canvasRef.current;
      if (!ctx || !canvas) return;
      void be.redrawElements();
      const img = base ?? getCanvasImageData();
      if (!img) return;
      const bright = adjustBrightness(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), ditherBrightness);
      const contrast = adjustContrast(bright, ditherContrast);
      const dithered = applyDither(contrast, ditherAlg, ditherStrength, ditherMode);
      const packed = packImageData(dithered, ditherMode);
      const back = unpackImageData(packed, canvas.width, canvas.height, ditherMode);
      ctx.putImageData(back, 0, 0);
      be.saveToHistory(true);
    },
    [be, getCanvasImageData, ditherBrightness, ditherContrast, ditherAlg, ditherStrength, ditherMode],
  );

  // 参数变化自动刷新预览（跳过首次）
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const ctx = ctxRef.current;
    if (!ctx) return;
    if (!fileRef.current?.files?.length) {
      refreshPreview(be.getNoneDitheredImage());
    } else {
      he.finishCrop(() => refreshPreview());
    }
  }, [ditherBrightness, ditherContrast, ditherAlg, ditherStrength, ditherMode]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 文件选择 */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!file || !ctx || !canvas) return;
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(img.src);
      setHasImage(true);
      const match = img.width / img.height === canvas.width / canvas.height;
      if (match) {
        if (he.isCropMode()) he.exitCropMode();
        if (
          await showConfirm('检测到图片宽高比例与画布匹配，是否直接填充画布？点击"取消"将会进入裁剪模式。', '提示')
        ) {
          ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, canvas.width, canvas.height);
          be.saveToHistory();
          refreshPreview();
        } else {
          be.setActiveTool(null);
          he.initializeCrop(input);
        }
      } else {
        await showAlert('图片宽高比例与画布不匹配，将进入裁剪模式。请放大图片后移动图片使其充满画布, 再点击"完成"按钮。');
        be.setActiveTool(null);
        he.initializeCrop(input);
      }
    };
    img.src = URL.createObjectURL(file);
  };

  /** 完成裁剪 */
  const finishCrop = () => {
    he.finishCrop(() => refreshPreview());
  };

  /** 工具切换 */
  const handleTool = (tool: EditorTool) => {
    if (currentTool === tool) {
      be.setActiveTool(null);
      return;
    }
    if (tool === 'brush') {
      be.setActiveTool('brush');
      be.setBrushColor(brushColor);
    } else if (tool === 'eraser') {
      be.setActiveTool('eraser');
      be.setBrushColor('#FFFFFF');
    } else if (tool === 'text') {
      be.setActiveTool('text');
      be.setBrushColor(brushColor);
    } else if (tool === 'tmpl') {
      be.setActiveTool('tmpl');
      if (tmplName) loadTemplate(tmplName);
    }
  };

  /** 模板：选择 */
  const loadTemplate = (name: string) => {
    const def = findTemplate(name);
    if (!def) {
      setTmplVarDefs([]);
      return;
    }
    setTmplName(name);
    setTmplVarDefs(def.variables);
    const saved = be.loadTemplateVariables(name);
    const vars: Vars = {};
    def.variables.forEach((v) => {
      vars[v.name] = saved?.[v.name] ?? '';
    });
    setTmplVars(vars);
    const hasAny = Object.values(vars).some((v) => v && v.trim() !== '');
    void renderToCanvas(name, hasAny ? vars : {});
  };

  /** 模板：渲染到画布 */
  const renderToCanvas = async (name: string, vars: Vars) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!isConnected()) {
      await showAlert('请先连接设备再使用模板功能', '错误');
      return;
    }
    setTmplRendering(true);
    try {
      setStatusText('正在本地渲染模板...');
      setShowStatus(true);
      const ok = await renderTemplate(name, vars, canvas.width, canvas.height, canvas);
      if (!ok) {
        await showAlert(`渲染模板失败: 未知模板 ${name}`, '错误');
      }
      be.redrawElements();
      be.saveToHistory();
      setShowStatus(false);
    } catch (err) {
      console.error(err);
      await showAlert(`渲染模板失败: ${(err as Error).message}`, '错误');
      setShowStatus(false);
    } finally {
      setTmplRendering(false);
    }
  };

  /** 模板：变量变更 */
  const handleVarChange = (name: string, value: string) => {
    const next = { ...tmplVars, [name]: value };
    setTmplVars(next);
    if (tmplName) void renderToCanvas(tmplName, next);
  };

  /** 模板：填充默认值 */
  const fillDefaults = () => {
    const def = findTemplate(tmplName);
    if (!def) return;
    const vars: Vars = {};
    def.variables.forEach((v) => {
      vars[v.name] = v.value;
    });
    setTmplVars(vars);
    if (tmplName) void renderToCanvas(tmplName, vars);
  };

  /** 模板：清空变量 */
  const clearVars = () => {
    const def = findTemplate(tmplName);
    if (!def) return;
    const vars: Vars = {};
    def.variables.forEach((v) => {
      vars[v.name] = '';
    });
    setTmplVars(vars);
    if (tmplName) void renderToCanvas(tmplName, {});
  };

  /** 模板：重新渲染（保存变量） */
  const rerenderTemplate = async () => {
    if (!tmplName) return;
    const hasAny = Object.values(tmplVars).some((v) => v && v.trim() !== '');
    await renderToCanvas(tmplName, hasAny ? tmplVars : {});
    if (hasAny) be.saveTemplateVariables(tmplName, tmplVars);
    else if (be.loadTemplateVariables(tmplName)) be.deleteTemplateVariables(tmplName);
  };

  /** 发送单个通道 */
  const sendChannel = async (
    packed: Uint8Array,
    channel: 'bw' | 'red',
    startPct: number,
    endPct: number,
  ): Promise<number> => {
    const slotMode = slotSupported && selectedSlot >= 0;
    const started = Date.now();
    const result = await ble.sendImageData(
      packed,
      channel,
      slotMode,
      (done, total, compressed) => {
        setProgress(Math.round(startPct + (done / total) * (endPct - startPct)));
        if (compressed) {
          setCompressedInfo((prev) => {
            const step = channel === 'bw' ? '数据块' : '红色块';
            if (prev.some((p) => p.step === step)) return prev;
            return [...prev, { step, compressed: 0, original: packed.length }];
          });
        }
      },
      (t) => {
        setStatusText(`${t}, 总用时: ${((Date.now() - started) / 1000).toFixed(1)}s`);
        setShowStatus(true);
      },
    );
    if (result.compressedSize !== packed.length) {
      const step = channel === 'bw' ? '数据块' : '红色块';
      setCompressedInfo((prev) => {
        const idx = prev.findIndex((p) => p.step === step);
        if (idx < 0) return [...prev, { step, compressed: result.compressedSize, original: packed.length }];
        const next = [...prev];
        next[idx] = { step, compressed: result.compressedSize, original: packed.length };
        return next;
      });
    }
    return result.failed;
  };

  /** 发送图片 */
  const sendImage = async () => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    if (he.isCropMode()) {
      await showAlert('请先完成图片裁剪！发送已取消。');
      return;
    }
    setSending(true);
    setShowStatus(true);
    setProgress(0);
    setCompressedInfo([]);
    try {
      // 选择存储槽位（槽位模式）
      if (slotSupported && slots.count > 0 && selectedSlot >= 0) {
        if ((slots.usedMask & (1 << selectedSlot)) !== 0) {
          const ok = await showConfirm(`槽位 ${selectedSlot} 非空，发送新图片将覆盖原有图片，是否继续？`, '警告');
          if (!ok) return;
        }
        await write(CMD.SET_SLOT, [0, selectedSlot]);
      }
      const raw = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // 竖屏屏幕旋转
      let img = raw;
      const sizeDefNow = findCanvasSize(canvasSize);
      const rotate = chipType === '4e' ? 90 : sizeDefNow?.rotate ?? 0;
      if (rotate) img = rotateImage(img, rotate);

      const packed = packImageData(img, ditherMode);
      await write(CMD.INIT);
      await new Promise((r) => setTimeout(r, 200));

      let failed = 0;
      if (ditherMode === 'BWR') {
        const half = Math.floor(packed.length / 2);
        const bw = packed.slice(0, half);
        const red = packed.slice(half);
        if (['29', '2b'].includes(epdDriver)) {
          const [b, r] = splitLongting(packed);
          failed += await sendChannel(b, 'bw', 0, 50);
          failed += await sendChannel(r, 'red', 50, 100);
        } else if (['08', '09', '1d', '1e'].includes(epdDriver)) {
          failed += await sendChannel(interleave2bpp(bw, red), 'bw', 0, 100);
        } else if (chipType === '4e') {
          failed += await sendChannel(mirrorRows(bw, img.width, img.height), 'bw', 0, 50);
          failed += await sendChannel(mirrorRows(red, img.width, img.height), 'red', 50, 100);
        } else {
          failed += await sendChannel(bw, 'bw', 0, 50);
          failed += await sendChannel(red, 'red', 50, 100);
        }
      } else if (ditherMode === 'BW') {
        if (['28', '2a'].includes(epdDriver)) {
          failed += await sendChannel(Uint8Array.from(packed, (b) => ~b & 255), 'bw', 0, 100);
        } else if (['08', '09', '1d', '1e'].includes(epdDriver)) {
          const fill = new Uint8Array(packed.length).fill(255);
          failed += await sendChannel(interleave2bpp(packed, fill), 'bw', 0, 100);
        } else {
          failed += await sendChannel(packed, 'bw', 0, 100);
        }
      } else if (ditherMode === 'BWRY') {
        let data = packed;
        if (epdDriver === '13' && !a0FixEnabled) {
          data = reorderRows(packed, img.width, img.height);
        }
        failed += await sendChannel(data, 'bw', 0, 100);
      } else if (ditherMode === 'SPECTRA6') {
        failed += await sendChannel(packed, 'bw', 0, 100);
      } else {
        setShowStatus(false);
        setStatusText('当前固件不支持此颜色模式。');
        setTimeout(() => setShowStatus(false), 5000);
        return;
      }

      setProgress(100);
      await write(CMD.REFRESH);
      let msg = `发送耗时: ${((Date.now() - startTimeRef.current) / 1000).toFixed(1)}s`;
      if (slotSupported && selectedSlot >= 0 && compressedInfo.length > 0) {
        const totalC = compressedInfo.reduce((a, b) => a + b.compressed, 0);
        const totalO = compressedInfo.reduce((a, b) => a + b.original, 0);
        msg += `(压缩比: ${((totalC / totalO) * 100).toFixed(2)}%)`;
      }
      if (failed > 0) {
        msg += `, 失败块数: ${failed}`;
        await showAlert(`发送完成，但有 ${failed} 块数据发送失败，如果屏幕显示不正常，请重新发送！`, '注意');
      }
      addLog(`${msg}, 屏幕刷新完成前请不要操作！`);
      setStatusText(`发送完成！${msg}`);
      setShowStatus(true);
      await showAlert(`${msg}, 屏幕刷新完成前请不要操作！`, '发送完成');
      setTimeout(() => setShowStatus(false), 5000);
    } catch (err) {
      console.error(err);
      addLog(`发送失败: ${(err as Error).message}`, '⚠️');
    } finally {
      setSending(false);
    }
  };

  const startTimeRef = useRef(0);
  useEffect(() => {
    startTimeRef.current = Date.now();
  }, []);

  /** 下载 C 数组 */
  const downloadArray = () => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    if (he.isCropMode()) {
      void showAlert('请先完成图片裁剪！下载已取消。');
      return;
    }
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const rotate = chipType === '4e' ? 90 : sizeDef?.rotate ?? 0;
    const rotated = rotate ? rotateImage(img, rotate) : img;
    const packed = packImageData(rotated, ditherMode);
    if (ditherMode === 'SPECTRA6' && packed.length !== rotated.width * rotated.height) {
      void showAlert('数组大小不匹配。请检查图像尺寸和模式。', '⚠️');
      return;
    }
    const content = exportCArray(packed, rotated.width, rotated.height, ditherMode);
    const blob = new Blob([content], { type: 'text/plain' });
    const a = document.createElement('a');
    a.download = 'imagedata.h';
    a.href = URL.createObjectURL(blob);
    a.click();
    URL.revokeObjectURL(a.href);
  };

  /** 旋转画布 */
  const rotateCanvas = () => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = data.height;
    canvas.height = data.width;
    const tmp = document.createElement('canvas');
    tmp.width = data.width;
    tmp.height = data.height;
    tmp.getContext('2d')!.putImageData(data, 0, 0);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((90 * Math.PI) / 180);
    ctx.drawImage(tmp, -data.width / 2, -data.height / 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    be.clearHistory();
    be.clearElements();
    be.saveToHistory();
  };

  /** 清除画布 */
  const clearCanvas = async () => {
    if (!(await showConfirm('是否清除画布内容?'))) return;
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    be.clearElements();
    if (he.isCropMode()) he.exitCropMode();
    be.saveToHistory();
    setHasImage(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  /** 重新裁剪 */
  const recrop = () => {
    if (!fileRef.current?.files?.length || he.isCropMode()) return;
    be.setActiveTool(null);
    he.initializeCrop(fileRef.current);
  };

  /** 画布事件绑定 */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onMouseDown = (e: MouseEvent) => {
      if (cropMode) {
        if (e.button === 2) e.preventDefault();
        he.handleMouseDown(e);
        return;
      }
      handlersRef.current.startPaint(e);
    };
    const onMouseMove = (e: MouseEvent) => {
      if (cropMode) {
        he.handleMouseMove(e);
        return;
      }
      handlersRef.current.paint(e);
    };
    const onMouseUp = () => {
      if (cropMode) {
        he.handleMouseUp();
        return;
      }
      handlersRef.current.endPaint();
    };
    const onClick = (e: MouseEvent) => {
      if (cropMode) return;
      handlersRef.current.canvasClick(e);
    };
    const onWheel = (e: WheelEvent) => {
      if (cropMode) he.handleWheel(e);
    };
    const onCtx = (e: MouseEvent) => e.preventDefault();
    const onTouchStart = (e: TouchEvent) => {
      if (cropMode) he.handleTouchStart(e);
      else handlersRef.current.touchStart(e);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (cropMode) he.handleTouchMove(e);
      else handlersRef.current.touchMove(e);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (cropMode) he.handleTouchEnd();
      else handlersRef.current.touchEnd(e);
    };
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onCtx);
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    return () => {
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onCtx);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [cropMode, he]);

  const handlersRef = useRef({
    startPaint: (_e: MouseEvent) => {},
    paint: (_e: MouseEvent) => {},
    endPaint: () => {},
    canvasClick: (_e: MouseEvent) => {},
    touchStart: (_e: TouchEvent) => {},
    touchMove: (_e: TouchEvent) => {},
    touchEnd: (_e: TouchEvent) => {},
  });

  // 把编辑器事件桥接到 handlersRef（编辑器内部方法）
  useEffect(() => {
    handlersRef.current = {
      startPaint: (e: MouseEvent) => {
        const internal = be.internal;
        const pos = canvasPos(e.clientX, e.clientY);
        const tool = internal.currentTool;
        if (tool === 'text') {
          // 命中检测并选中文字
          const hit = hitTestText(internal, pos);
          if (hit && hit === internal.selectedTextElement) {
            internal.setDraggingText(true);
            internal.setDragOffset(hit.x! - pos.x, hit.y! - pos.y);
            internal.setSelectedTextElement(hit);
            return;
          }
        }
        if (tool === 'brush' || tool === 'eraser') {
          internal.setPainting(true);
          internal.setLastPos(0, 0);
          paintStroke(internal, pos);
        }
      },
      paint: (e: MouseEvent) => {
        const internal = be.internal;
        const tool = internal.currentTool;
        if (!tool) return;
        const pos = canvasPos(e.clientX, e.clientY);
        if (tool === 'text') {
          if (internal.isDraggingText && internal.selectedTextElement) {
            dragTextElement(internal, pos);
          }
        } else if (internal.painting) {
          paintStroke(internal, pos);
        }
      },
      endPaint: () => {
        const internal = be.internal;
        if (internal.painting || internal.isDraggingText) be.saveToHistory();
        internal.setPainting(false);
        internal.setDraggingText(false);
        internal.setLastPos(0, 0);
      },
      canvasClick: (e: MouseEvent) => {
        const internal = be.internal;
        if (internal.currentTool === 'text' && internal.isTextPlacementMode) {
          placeTextElement(internal, canvasPos(e.clientX, e.clientY));
        }
      },
      touchStart: (e: TouchEvent) => {
        e.preventDefault();
        const t = e.touches[0];
        const internal = be.internal;
        if (internal.currentTool === 'text' && internal.isTextPlacementMode) {
          canvasRef.current?.dispatchEvent(new MouseEvent('click', { clientX: t.clientX, clientY: t.clientY }));
          return;
        }
        canvasRef.current?.dispatchEvent(new MouseEvent('mousedown', { clientX: t.clientX, clientY: t.clientY }));
        canvasRef.current?.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      },
      touchMove: (e: TouchEvent) => {
        e.preventDefault();
        const t = e.touches[0];
        canvasRef.current?.dispatchEvent(new MouseEvent('mousemove', { clientX: t.clientX, clientY: t.clientY }));
      },
      touchEnd: (e: TouchEvent) => {
        e.preventDefault();
        handlersRef.current.endPaint();
      },
    };
  }, [be, canvasRef]);

  const canvasPos = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  const hitTestText = (internal: typeof be.internal, pos: { x: number; y: number }) => {
    const ctx = ctxRef.current;
    if (!ctx) return null;
    const els = internal.elements;
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (el.type !== 'text') continue;
      const style = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') + (el.font || '');
      ctx.font = style;
      const tw = ctx.measureText(el.text || '').width;
      const m = (el.font || '').match(/(\d+)px/);
      const fs = m ? parseInt(m[1], 10) : 14;
      const th = fs * 1.2;
      const margin = 5;
      if (
        pos.x >= (el.x ?? 0) - margin &&
        pos.x <= (el.x ?? 0) + tw + margin &&
        pos.y >= (el.y ?? 0) - th + margin &&
        pos.y <= (el.y ?? 0) + margin
      ) {
        return el;
      }
    }
    return null;
  };

  const paintStroke = (internal: typeof be.internal, pos: { x: number; y: number }) => {
    const last = internal.lastPos;
    const el =
      last.x === 0 && last.y === 0
        ? { type: 'circle', x: pos.x, y: pos.y, radius: internal.brushSize / 2, color: internal.brushColor, fill: true }
        : { type: 'line', x1: last.x, y1: last.y, x2: pos.x, y2: pos.y, color: internal.brushColor, width: internal.brushSize };
    internal.addElement(el);
    void internal.template?.renderElement(el);
    internal.setLastPos(pos.x, pos.y);
  };

  const dragTextElement = (internal: typeof be.internal, pos: { x: number; y: number }) => {
    const ctx = ctxRef.current;
    const canvas = canvasRef.current;
    const el = internal.selectedTextElement;
    if (!el || !ctx || !canvas) return;
    const off = internal.dragOffset;
    el.x = pos.x + off.x;
    el.y = pos.y + off.y;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    void internal.template?.renderElement(el);
  };

  const placeTextElement = (internal: typeof be.internal, pos: { x: number; y: number }) => {
    const pending = internal.pendingText;
    if (!pending) return;
    const el = {
      type: 'text',
      text: pending.text,
      x: pos.x,
      y: pos.y,
      font: pending.fontSize + 'px ' + pending.fontFamily,
      color: internal.brushColor,
      bold: internal.textBold,
      italic: internal.textItalic,
    };
    internal.addElement(el);
    internal.setSelectedTextElement(el);
    void internal.template?.renderElement(el);
    be.saveToHistory();
    internal.setPendingText(null);
    internal.setTextPlacementMode(false);
    be.onTextPlacedRef.current?.();
  };

  /** 添加文字 */
  const addText = () => {
    if (!textInput.trim()) {
      void showAlert('请输入文字内容');
      return;
    }
    be.setBrushColor(brushColor);
    be.setTextBold(textBold);
    be.setTextItalic(textItalic);
    void be.startTextPlacement(textInput, fontFamily, fontSize);
    setTextInput('');
  };

  const toolTitle: Record<string, string> = {
    brush: '画笔模式',
    eraser: '橡皮擦',
    text: '插入文字',
    tmpl: '模板渲染',
  };

  return (
    <div className="card">
      <div className="card-header">🖼 图片上传</div>
      <div className="card-body">
        <div className="flex-container">
          <div className="flex-group">
            <label>上传图片:</label>
            <input ref={fileRef} type="file" accept=".png,.jpg,.bmp,.webp,.jpeg" onChange={(e) => void handleFileChange(e)} />
          </div>
        </div>

        {debugMode && (
          <div className="flex-container">
            <div className="flex-group">
              <label>画布尺寸:</label>
              <select value={canvasSize} onChange={(e) => setCanvasSize(e.target.value)}>
                {CANVAS_SIZES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name.replace(/_/g, ' ').replace(/(\d+)\s(\d+)\s(\d+)/, '$1 ($2x$3)')}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-group">
              <label>颜色模式:</label>
              <select value={ditherMode} onChange={(e) => setDitherMode(e.target.value as typeof ditherMode)}>
                <option value="BW">双色(黑白)</option>
                <option value="BWR">三色(黑白红)</option>
                <option value="BWRY">四色(黑白红黄)</option>
                <option value="SPECTRA6">六色(黑白红黄蓝绿)</option>
                <option value="4G">四级灰度(黑白)</option>
                <option value="16G">十六级灰度(黑白)</option>
              </select>
            </div>
          </div>
        )}

        <div className="flex-container">
          <div className="flex-group">
            <label>抖动算法:</label>
            <select value={ditherAlg} onChange={(e) => setDitherAlg(e.target.value)}>
              <option value="floydSteinberg">Floyd-Steinberg</option>
              <option value="jarvis">Jarvis-Judice-Ninke</option>
              <option value="stucki">Stucki</option>
              <option value="burkes">Burkes</option>
              <option value="sierra">Sierra</option>
              <option value="atkinson">Atkinson</option>
              <option value="bayer">Bayer</option>
              <option value="none">无抖动</option>
            </select>
          </div>
          <div className="flex-group">
            <label>抖动强度:</label>
            <input type="range" min="0" max="5" step="0.1" value={ditherStrength} onChange={(e) => setDitherStrength(parseFloat(e.target.value))} />
            <label>{ditherStrength.toFixed(1)}</label>
          </div>
          <div className="flex-group">
            <label>亮度:</label>
            <input type="range" min="0.5" max="1.5" step="0.1" value={ditherBrightness} onChange={(e) => setDitherBrightness(parseFloat(e.target.value))} />
            <label>{ditherBrightness.toFixed(1)}</label>
          </div>
          <div className="flex-group">
            <label>对比度:</label>
            <input type="range" min="0.5" max="2" step="0.1" value={ditherContrast} onChange={(e) => setDitherContrast(parseFloat(e.target.value))} />
            <label>{ditherContrast.toFixed(1)}</label>
          </div>
        </div>

        <hr className="divider" />

        {showStatus && (
          <div className="status-bar">
            <b>状态：</b>
            <span>{statusText}</span>
            {sending && (
              <div className="send-progress">
                <div className="send-progress-bar" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        )}

        <div className="flex-container">
          <div className="flex-group">
            {debugMode && (
              <button className="secondary" onClick={rotateCanvas}>
                旋转画布
              </button>
            )}
            <button className="secondary" onClick={() => void clearCanvas()}>
              清除画布
            </button>
            <button className="secondary" onClick={recrop} disabled={!hasImage || cropMode}>
              重新裁剪
            </button>
            <button className="secondary" onClick={downloadArray}>
              下载数组
            </button>
            <button className="primary" onClick={() => void sendImage()} disabled={busy}>
              发送图片
            </button>
          </div>
        </div>

        <div className={`canvas-container ${cropMode ? 'crop-mode' : ''}`}>
          {canvasTitle && <div className="canvas-title">{canvasTitle}</div>}
          <canvas ref={canvasRef} width={400} height={300} />
          {cropMode && (
            <div className="flex-container" style={{ marginTop: 8 }}>
              <div className="flex-group">
                <button className="tool-button crop-btn" title="放大" onClick={() => he.zoomBy(1.1)}>
                  🔍+
                </button>
                <button className="tool-button crop-btn" title="缩小" onClick={() => he.zoomBy(1 / 1.1)}>
                  🔍-
                </button>
                <button className="tool-button crop-btn" title="逆时针旋转" onClick={() => he.rotate(-90)}>
                  ↺
                </button>
                <button className="tool-button crop-btn" title="顺时针旋转" onClick={() => he.rotate(90)}>
                  ↻
                </button>
                <button className="tool-button crop-btn" title="左移" onClick={() => he.pan(-10, 0)}>
                  ←
                </button>
                <button className="tool-button crop-btn" title="上移" onClick={() => he.pan(0, -10)}>
                  ↑
                </button>
                <button className="tool-button crop-btn" title="下移" onClick={() => he.pan(0, 10)}>
                  ↓
                </button>
                <button className="tool-button crop-btn" title="右移" onClick={() => he.pan(10, 0)}>
                  →
                </button>
              </div>
              <div className="flex-group right">
                <button
                  className="crop-btn"
                  onClick={() =>
                    void showAlert(
                      '鼠标：左键拖动平移，滚轮缩放，右键或Alt+左键拖动旋转。触摸：单指拖动平移，双指捏合缩放。除此之外，还可以使用下面按钮执行上述操作。',
                      '裁剪模式帮助',
                    )
                  }
                >
                  帮助
                </button>
                <button
                  className="crop-btn"
                  onClick={() => {
                    he.resetStates(true);
                  }}
                >
                  重置
                </button>
                <button className="crop-btn primary" onClick={finishCrop}>
                  完成
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex-container">
          <div className="flex-group">
            <button className={`tool-button ${currentTool === 'brush' ? 'active' : ''}`} disabled={cropMode} onClick={() => handleTool('brush')}>
              🖌 画笔
            </button>
            <button className={`tool-button ${currentTool === 'eraser' ? 'active' : ''}`} disabled={cropMode} onClick={() => handleTool('eraser')}>
              🧽 橡皮擦
            </button>
            <button className={`tool-button ${currentTool === 'text' ? 'active' : ''}`} disabled={cropMode} onClick={() => handleTool('text')}>
              🔤 文字
            </button>
            <button className={`tool-button ${currentTool === 'tmpl' ? 'active' : ''}`} disabled={cropMode} onClick={() => handleTool('tmpl')}>
              📋 模板
            </button>
            {currentTool && (
              <>
                <button className="tool-button" title="撤销 (Ctrl+Z)" disabled={cropMode || undoDisabled} onClick={() => be.undo()}>
                  ↩ 撤销
                </button>
                <button className="tool-button" title="重做 (Ctrl+Y)" disabled={cropMode || redoDisabled} onClick={() => be.redo()}>
                  ↪ 重做
                </button>
              </>
            )}
            {currentTool && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{toolTitle[currentTool] ?? ''}</span>}
          </div>
        </div>

        {(currentTool === 'brush' || currentTool === 'eraser' || currentTool === 'text') && (
          <div className="flex-container">
            <div className="flex-group">
              <label>颜色:</label>
              <select
                value={brushColor}
                disabled={currentTool === 'eraser'}
                onChange={(e) => {
                  const v = e.target.value;
                  setBrushColor(v);
                  be.setBrushColor(v);
                }}
              >
                {BRUSH_COLORS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <label>粗细:</label>
              <input
                type="number"
                value={brushSize}
                min={1}
                max={100}
                disabled={currentTool === 'text'}
                style={{ width: 70 }}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setBrushSize(v);
                  be.setBrushSize(v);
                }}
              />
            </div>
          </div>
        )}

        {currentTool === 'text' && (
          <div className="flex-container">
            <div className="flex-group">
              <label>字体:</label>
              <select value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
                {FONTS.map((f) => (
                  <option key={f.value} value={f.value} style={{ fontFamily: f.value }}>
                    {f.label}
                  </option>
                ))}
              </select>
              <label>大小:</label>
              <input type="number" value={fontSize} min={1} max={100} style={{ width: 70 }} onChange={(e) => setFontSize(parseInt(e.target.value, 10))} />
            </div>
            <div className="flex-group">
              <input type="text" value={textInput} placeholder="输入文字" style={{ width: 150 }} onChange={(e) => setTextInput(e.target.value)} />
              <button
                className={`tool-button ${textBold ? 'primary' : ''}`}
                title="粗体"
                onClick={() => {
                  setTextBold(!textBold);
                  be.setTextBold(!textBold);
                }}
              >
                B
              </button>
              <button
                className={`tool-button ${textItalic ? 'primary' : ''}`}
                title="斜体"
                onClick={() => {
                  setTextItalic(!textItalic);
                  be.setTextItalic(!textItalic);
                }}
              >
                I
              </button>
              <button className="primary" onClick={addText}>
                添加文字
              </button>
            </div>
          </div>
        )}

        {currentTool === 'tmpl' && (
          <>
            <div className="flex-container">
              <div className="flex-group">
                <label>选择模板:</label>
                <select value={tmplName} onChange={(e) => loadTemplate(e.target.value)}>
                  <option value="">-- 选择模板 --</option>
                  {templates.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.display || t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-group">
                <button className="secondary" onClick={fillDefaults} disabled={!tmplName}>
                  填充默认值
                </button>
                <button className="secondary" onClick={clearVars} disabled={!tmplName}>
                  清空变量
                </button>
                <button className="primary" onClick={() => void rerenderTemplate()} disabled={!tmplName || tmplRendering}>
                  {tmplRendering ? '渲染中...' : '重新渲染'}
                </button>
              </div>
            </div>
            {tmplVarDefs.length > 0 && (
              <div className="flex-container tmpl-vars">
                {tmplVarDefs.map((v) => (
                  <div className="flex-group" key={v.name}>
                    <label>
                      {v.name}
                      {v.type === 'image' ? ' 🖼' : ''}
                    </label>
                    {v.type === 'qrcode' ? (
                      <div className="qrcode-input">
                        <input
                          type="text"
                          value={tmplVars[v.name] || ''}
                          placeholder={v.value}
                          onChange={(e) => handleVarChange(v.name, e.target.value)}
                        />
                        <button
                          className="qrcode-btn"
                          title="填入当前蓝牙名称"
                          onClick={() => handleVarChange(v.name, app.ble.device?.name || '')}
                        >
                          📡
                        </button>
                      </div>
                    ) : v.type === 'image' ? (
                      <input
                        type="file"
                        accept="image/*"
                        style={{ fontSize: 12 }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const result = ev.target?.result as string;
                            if (result.length > 300 * 1024) {
                              e.target.value = '';
                              void showAlert('图片大小不能超过 200KB');
                              return;
                            }
                            handleVarChange(v.name, result);
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    ) : (
                      <input
                        type="text"
                        value={tmplVars[v.name] || ''}
                        placeholder={v.value}
                        onChange={(e) => handleVarChange(v.name, e.target.value)}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* 预览 */}
        {previewImage && (
          <div className="modal-overlay preview-modal" onClick={(e) => e.target === e.currentTarget && setPreviewImage(null)}>
            <div className="modal-container">
              <div className="modal-content">
                <div className="modal-title">槽位 {previewImage.slot} 预览</div>
                {previewImage.loading ? (
                  <div style={{ textAlign: 'center', padding: 20 }}>
                    下载中... {previewImage.received}/{previewImage.total}
                  </div>
                ) : (
                  <img className="preview-image" src={previewImage.dataUrl} alt="预览" />
                )}
                <div className="modal-actions">
                  <button className="primary" onClick={() => setPreviewImage(null)}>
                    关闭
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
