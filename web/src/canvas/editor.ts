/**
 * 画布编辑器 Hook（等价移植自 epdiy.cn 上位机 Y1）
 * 画笔 / 橡皮擦 / 文字放置与拖动 / 撤销重做 / 历史
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ElementRenderer, CanvasElement } from './renderer';

export type EditorTool = 'brush' | 'eraser' | 'text' | 'tmpl' | null;

export interface EditorApi {
  canvasTitle: string;
  setCanvasTitle: (t: string) => void;
  currentTool: EditorTool;
  undoDisabled: boolean;
  redoDisabled: boolean;
  init: () => void;
  saveToHistory: (dithered?: boolean) => void;
  clearHistory: () => void;
  undo: () => void;
  redo: () => void;
  getNoneDitheredImage: () => ImageData | null;
  setActiveTool: (tool: EditorTool, title?: string) => void;
  setBrushColor: (c: string) => void;
  setBrushSize: (s: number) => void;
  setTextBold: (b: boolean) => void;
  setTextItalic: (i: boolean) => void;
  startTextPlacement: (text: string, font: string, size: number) => void;
  onTextPlacedRef: { current: (() => void) | null };
  redrawElements: () => void;
  clearElements: () => void;
  updateTemplateSize: (w: number, h: number) => void;
  saveTemplateVariables: (name: string, vars: Record<string, string>) => void;
  deleteTemplateVariables: (name: string) => void;
  loadTemplateVariables: (name: string) => Record<string, string> | null;
  /** 供裁剪管理器等访问内部状态 */
  internal: {
    get elements(): CanvasElement[];
    setElements: (els: CanvasElement[]) => void;
    get template(): ElementRenderer | null;
    setTemplate: (t: ElementRenderer | null) => void;
    get brushColor(): string;
    setBrushColor: (c: string) => void;
    get brushSize(): number;
    get currentTool(): EditorTool;
    get isTextPlacementMode(): boolean;
    setTextPlacementMode: (v: boolean) => void;
    get pendingText(): { text: string; fontFamily: string; fontSize: number } | null;
    setPendingText: (t: { text: string; fontFamily: string; fontSize: number } | null) => void;
    get textBold(): boolean;
    get textItalic(): boolean;
    get selectedTextElement(): CanvasElement | null;
    setSelectedTextElement: (e: CanvasElement | null) => void;
    get isDraggingText(): boolean;
    setDraggingText: (v: boolean) => void;
    get dragOffset(): { x: number; y: number };
    setDragOffset: (x: number, y: number) => void;
    get painting(): boolean;
    setPainting: (v: boolean) => void;
    get lastPos(): { x: number; y: number };
    setLastPos: (x: number, y: number) => void;
    addElement: (el: CanvasElement) => void;
  };
}

const HISTORY_LIMIT = 100;
const TEMPLATE_VARS_KEY = 'epd_template_vars';

export function useCanvasEditor(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  ctxRef: React.RefObject<CanvasRenderingContext2D | null>,
): EditorApi {
  const [canvasTitle, setCanvasTitle] = useState('');
  const [currentTool, setCurrentTool] = useState<EditorTool>(null);
  const [undoDisabled, setUndoDisabled] = useState(true);
  const [redoDisabled, setRedoDisabled] = useState(true);

  const stateRef = useRef({
    elements: [] as CanvasElement[],
    template: null as ElementRenderer | null,
    historyStack: [] as { imageData: ImageData; elements: CanvasElement[]; dithered: boolean }[],
    historyStep: -1,
    painting: false,
    lastX: 0,
    lastY: 0,
    brushColor: '#000000',
    brushSize: 2,
    currentTool: null as EditorTool,
    isTextPlacementMode: false,
    textBold: false,
    textItalic: false,
    selectedTextElement: null as CanvasElement | null,
    isDraggingText: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    pendingText: null as { text: string; fontFamily: string; fontSize: number } | null,
  });

  const onTextPlacedRef = useRef<(() => void) | null>(null);

  const updateHistoryFlags = useCallback(() => {
    const s = stateRef.current;
    setUndoDisabled(s.historyStep <= 0);
    setRedoDisabled(s.historyStep >= s.historyStack.length - 1);
  }, []);

  const saveToHistory = useCallback(
    (dithered = false) => {
      const s = stateRef.current;
      const ctx = ctxRef.current;
      const canvas = canvasRef.current;
      if (!ctx || !canvas) return;
      s.historyStack = s.historyStack.slice(0, s.historyStep + 1);
      s.historyStack.push({
        imageData: ctx.getImageData(0, 0, canvas.width, canvas.height),
        elements: JSON.parse(JSON.stringify(s.elements)),
        dithered,
      });
      s.historyStep++;
      if (s.historyStack.length > HISTORY_LIMIT) {
        s.historyStack.shift();
        s.historyStep--;
      }
      updateHistoryFlags();
    },
    [ctxRef, canvasRef, updateHistoryFlags],
  );

  const restoreHistory = useCallback(() => {
    const s = stateRef.current;
    const ctx = ctxRef.current;
    const step = s.historyStack[s.historyStep];
    if (step && ctx) {
      ctx.putImageData(step.imageData, 0, 0);
      s.elements = JSON.parse(JSON.stringify(step.elements));
    }
    updateHistoryFlags();
  }, [ctxRef, updateHistoryFlags]);

  const undo = useCallback(() => {
    const s = stateRef.current;
    if (s.historyStep > 0) {
      s.historyStep--;
      restoreHistory();
    }
  }, [restoreHistory]);

  const redo = useCallback(() => {
    const s = stateRef.current;
    if (s.historyStep < s.historyStack.length - 1) {
      s.historyStep++;
      restoreHistory();
    }
  }, [restoreHistory]);

  const clearHistory = useCallback(() => {
    stateRef.current.historyStack = [];
    stateRef.current.historyStep = -1;
    updateHistoryFlags();
  }, [updateHistoryFlags]);

  const getNoneDitheredImage = useCallback((): ImageData | null => {
    const s = stateRef.current;
    for (let i = s.historyStack.length - 1; i >= 0; i--) {
      if (!s.historyStack[i].dithered) return s.historyStack[i].imageData;
    }
    return null;
  }, []);

  const endPaint = useCallback(() => {
    const s = stateRef.current;
    if (s.painting || s.isDraggingText) saveToHistory();
    s.painting = false;
    s.isDraggingText = false;
    s.lastX = 0;
    s.lastY = 0;
  }, [saveToHistory]);

  /** 坐标换算：屏幕坐标 → 画布坐标 */
  const toCanvasPos = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left) * (canvas.width / rect.width),
        y: (clientY - rect.top) * (canvas.height / rect.height),
      };
    },
    [canvasRef],
  );

  /** 文字元素命中测试 */
  const hitTestText = useCallback(
    (pos: { x: number; y: number }): CanvasElement | null => {
      const s = stateRef.current;
      const ctx = ctxRef.current;
      if (!ctx) return null;
      for (let i = s.elements.length - 1; i >= 0; i--) {
        const el = s.elements[i];
        if (el.type !== 'text') continue;
        const style = (el.italic ? 'italic ' : '') + (el.bold ? 'bold ' : '') + (el.font || '');
        ctx.font = style;
        const textWidth = ctx.measureText(el.text || '').width;
        const sizeMatch = (el.font || '').match(/(\d+)px/);
        const fontSize = sizeMatch ? parseInt(sizeMatch[1], 10) : 14;
        const textHeight = fontSize * 1.2;
        const margin = 5;
        if (
          pos.x >= (el.x ?? 0) - margin &&
          pos.x <= (el.x ?? 0) + textWidth + margin &&
          pos.y >= (el.y ?? 0) - textHeight + margin &&
          pos.y <= (el.y ?? 0) + margin
        ) {
          return el;
        }
      }
      return null;
    },
    [ctxRef],
  );

  /** 绘制：落点画点（circle），拖动画线（line） */
  const paintStroke = useCallback(
    (pos: { x: number; y: number }) => {
      const s = stateRef.current;
      let el: CanvasElement;
      if (s.lastX === 0 && s.lastY === 0) {
        el = { type: 'circle', x: pos.x, y: pos.y, radius: s.brushSize / 2, color: s.brushColor, fill: true };
      } else {
        el = { type: 'line', x1: s.lastX, y1: s.lastY, x2: pos.x, y2: pos.y, color: s.brushColor, width: s.brushSize };
      }
      s.elements.push(el);
      void s.template?.renderElement(el);
      s.lastX = pos.x;
      s.lastY = pos.y;
    },
    [],
  );

  /** 拖动文字 */
  const dragText = useCallback(
    (pos: { x: number; y: number }) => {
      const s = stateRef.current;
      const ctx = ctxRef.current;
      const canvas = canvasRef.current;
      const el = s.selectedTextElement;
      if (!el || !ctx || !canvas) return;
      el.x = pos.x + s.dragOffsetX;
      el.y = pos.y + s.dragOffsetY;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      void s.template?.renderElement(el);
    },
    [ctxRef, canvasRef],
  );

  // ---- 事件处理器（挂到 canvas 上，由组件绑定） ----

  const handlers = useRef({
    startPaint: (e: MouseEvent) => {
      const s = stateRef.current;
      const pos = toCanvasPos(e.clientX, e.clientY);
      if (s.currentTool === 'text') {
        const hit = hitTestText(pos);
        if (hit && hit === s.selectedTextElement) {
          s.isDraggingText = true;
          s.dragOffsetX = hit.x! - pos.x;
          s.dragOffsetY = hit.y! - pos.y;
          return;
        }
      }
      if (s.currentTool === 'brush' || s.currentTool === 'eraser') {
        s.painting = true;
        paintStroke(pos);
      }
    },
    paint: (e: MouseEvent) => {
      const s = stateRef.current;
      if (!s.currentTool) return;
      const pos = toCanvasPos(e.clientX, e.clientY);
      if (s.currentTool === 'text') {
        if (s.isDraggingText && s.selectedTextElement) dragText(pos);
      } else if (s.painting) {
        paintStroke(pos);
      }
    },
    endPaint: () => endPaint(),
    canvasClick: (e: MouseEvent) => {
      const s = stateRef.current;
      if (s.currentTool === 'text' && s.isTextPlacementMode) placeText(toCanvasPos(e.clientX, e.clientY));
    },
    keyboard: (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        redo();
      }
    },
    touchStart: (e: TouchEvent) => {
      e.preventDefault();
      const touch = e.touches[0];
      const s = stateRef.current;
      if (s.currentTool === 'text' && s.isTextPlacementMode) {
        canvasRef.current?.dispatchEvent(new MouseEvent('click', { clientX: touch.clientX, clientY: touch.clientY }));
        return;
      }
      canvasRef.current?.dispatchEvent(new MouseEvent('mousedown', { clientX: touch.clientX, clientY: touch.clientY }));
      canvasRef.current?.dispatchEvent(new MouseEvent('mousemove', { clientX: touch.clientX, clientY: touch.clientY }));
    },
    touchMove: (e: TouchEvent) => {
      e.preventDefault();
      const touch = e.touches[0];
      canvasRef.current?.dispatchEvent(new MouseEvent('mousemove', { clientX: touch.clientX, clientY: touch.clientY }));
    },
    touchEnd: (e: TouchEvent) => {
      e.preventDefault();
      endPaint();
    },
  });

  const placeText = useCallback(
    (pos: { x: number; y: number }) => {
      const s = stateRef.current;
      const pending = s.pendingText;
      if (!pending) return;
      const el: CanvasElement = {
        type: 'text',
        text: pending.text,
        x: pos.x,
        y: pos.y,
        font: pending.fontSize + 'px ' + pending.fontFamily,
        color: s.brushColor,
        bold: s.textBold,
        italic: s.textItalic,
      };
      s.elements.push(el);
      s.selectedTextElement = el;
      void s.template?.renderElement(el);
      saveToHistory();
      s.pendingText = null;
      s.isTextPlacementMode = false;
      onTextPlacedRef.current?.();
      setCurrentTool('text');
    },
    [saveToHistory],
  );

  const setActiveTool = useCallback((tool: EditorTool, _title?: string) => {
    const s = stateRef.current;
    s.currentTool = tool;
    s.isTextPlacementMode = false;
    s.isDraggingText = false;
    s.selectedTextElement = null;
    setCurrentTool(tool);
  }, []);

  const setBrushColor = useCallback((c: string) => {
    stateRef.current.brushColor = c;
  }, []);

  const setBrushSize = useCallback((size: number) => {
    stateRef.current.brushSize = size;
  }, []);

  const setTextBold = useCallback((b: boolean) => {
    stateRef.current.textBold = b;
  }, []);

  const setTextItalic = useCallback((i: boolean) => {
    stateRef.current.textItalic = i;
  }, []);

  const startTextPlacement = useCallback(
    async (text: string, font: string, size: number) => {
      if (!(text || '').trim()) return;
      stateRef.current.pendingText = { text, fontFamily: font || 'Arial', fontSize: size || 16 };
      stateRef.current.isTextPlacementMode = true;
    },
    [],
  );

  const redrawElements = useCallback(async () => {
    const s = stateRef.current;
    for (const el of s.elements) await s.template?.renderElement(el);
  }, []);

  const clearElements = useCallback(() => {
    stateRef.current.elements = [];
  }, []);

  const updateTemplateSize = useCallback((w: number, h: number) => {
    const s = stateRef.current;
    if (s.template) {
      s.template.width = w;
      s.template.height = h;
    }
  }, []);

  const saveTemplateVariables = useCallback((name: string, vars: Record<string, string>) => {
    try {
      const all = JSON.parse(localStorage.getItem(TEMPLATE_VARS_KEY) || '{}');
      all[name] = vars;
      localStorage.setItem(TEMPLATE_VARS_KEY, JSON.stringify(all));
    } catch (e) {
      console.error('saveTemplateVariables', e);
    }
  }, []);

  const deleteTemplateVariables = useCallback((name: string) => {
    try {
      const all = JSON.parse(localStorage.getItem(TEMPLATE_VARS_KEY) || '{}');
      if (all[name]) {
        delete all[name];
        localStorage.setItem(TEMPLATE_VARS_KEY, JSON.stringify(all));
      }
    } catch (e) {
      console.error('deleteTemplateVariables', e);
    }
  }, []);

  const loadTemplateVariables = useCallback((name: string): Record<string, string> | null => {
    try {
      return JSON.parse(localStorage.getItem(TEMPLATE_VARS_KEY) || '{}')[name] || null;
    } catch {
      return null;
    }
  }, []);

  const init = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = ctxRef.current;
    if (!canvas || !ctx) return;
    stateRef.current.template = new ElementRenderer(ctx, canvas.width, canvas.height);
  }, [canvasRef, ctxRef]);

  // 全局键盘监听（撤销/重做）
  useEffect(() => {
    const k = (e: KeyboardEvent) => handlers.current.keyboard(e);
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  const internal = {
    get elements() {
      return stateRef.current.elements;
    },
    setElements: (els: CanvasElement[]) => {
      stateRef.current.elements = els;
    },
    get template() {
      return stateRef.current.template;
    },
    setTemplate: (t: ElementRenderer | null) => {
      stateRef.current.template = t;
    },
    get brushColor() {
      return stateRef.current.brushColor;
    },
    setBrushColor: (c: string) => {
      stateRef.current.brushColor = c;
    },
    get brushSize() {
      return stateRef.current.brushSize;
    },
    get currentTool() {
      return stateRef.current.currentTool;
    },
    get isTextPlacementMode() {
      return stateRef.current.isTextPlacementMode;
    },
    setTextPlacementMode: (v: boolean) => {
      stateRef.current.isTextPlacementMode = v;
    },
    get pendingText() {
      return stateRef.current.pendingText;
    },
    setPendingText: (t: { text: string; fontFamily: string; fontSize: number } | null) => {
      stateRef.current.pendingText = t;
    },
    get textBold() {
      return stateRef.current.textBold;
    },
    get textItalic() {
      return stateRef.current.textItalic;
    },
    get selectedTextElement() {
      return stateRef.current.selectedTextElement;
    },
    setSelectedTextElement: (e: CanvasElement | null) => {
      stateRef.current.selectedTextElement = e;
    },
    get isDraggingText() {
      return stateRef.current.isDraggingText;
    },
    setDraggingText: (v: boolean) => {
      stateRef.current.isDraggingText = v;
    },
    get dragOffset() {
      return { x: stateRef.current.dragOffsetX, y: stateRef.current.dragOffsetY };
    },
    setDragOffset: (x: number, y: number) => {
      stateRef.current.dragOffsetX = x;
      stateRef.current.dragOffsetY = y;
    },
    get painting() {
      return stateRef.current.painting;
    },
    setPainting: (v: boolean) => {
      stateRef.current.painting = v;
    },
    get lastPos() {
      return { x: stateRef.current.lastX, y: stateRef.current.lastY };
    },
    setLastPos: (x: number, y: number) => {
      stateRef.current.lastX = x;
      stateRef.current.lastY = y;
    },
    addElement: (el: CanvasElement) => {
      stateRef.current.elements.push(el);
    },
  };

  return {
    canvasTitle,
    setCanvasTitle,
    currentTool,
    undoDisabled,
    redoDisabled,
    init,
    saveToHistory,
    clearHistory,
    undo,
    redo,
    getNoneDitheredImage,
    setActiveTool,
    setBrushColor,
    setBrushSize,
    setTextBold,
    setTextItalic,
    startTextPlacement,
    onTextPlacedRef,
    redrawElements,
    clearElements,
    updateTemplateSize,
    saveTemplateVariables,
    deleteTemplateVariables,
    loadTemplateVariables,
    internal,
  };
}
