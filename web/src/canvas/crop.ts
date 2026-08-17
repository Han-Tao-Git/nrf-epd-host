/**
 * 裁剪管理器（等价移植自 epdiy.cn 上位机 q1）
 * 鼠标：左键拖动平移、滚轮缩放、右键/Alt+左键旋转
 * 触摸：单指平移、双指捏合缩放
 */
import { useCallback, useState } from 'react';

export interface CropApi {
  cropMode: boolean;
  enterCropMode: () => void;
  exitCropMode: () => void;
  isCropMode: () => boolean;
  initializeCrop: (fileInput: HTMLInputElement | null) => void;
  finishCrop: (onDone: () => void) => void;
  updateTransform: () => void;
  resetStates: (resetRotation?: boolean) => void;
  handleZoom: (e: { preventDefault: () => void; deltaY: number }) => void;
  handleWheel: (e: WheelEvent) => void;
  handleMouseDown: (e: MouseEvent) => void;
  handleMouseMove: (e: MouseEvent) => void;
  handleMouseUp: () => void;
  handleTouchStart: (e: TouchEvent) => void;
  handleTouchMove: (e: TouchEvent) => void;
  handleTouchEnd: () => void;
  /** 变更状态（供 UI 按钮旋转/平移使用） */
  rotate: (deg: number) => void;
  pan: (dx: number, dy: number) => void;
  zoomBy: (factor: number) => void;
}

/** 模块级可变裁剪状态（与渲染循环解耦） */
const cropState = {
  srcImage: null as HTMLImageElement | null,
  zoom: 1,
  panX: 0,
  panY: 0,
  rotation: 0,
  isPanning: false,
  isRotating: false,
  lastX: 0,
  lastY: 0,
  pinchDist: 0,
  pinchZoom: 1,
};

export function useCropManager(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  setCanvasTitle: (t: string) => void,
): CropApi {
  const [cropMode, setCropMode] = useState(false);

  const isCropMode = useCallback(() => cropMode, [cropMode]);

  const updateTransform = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const img = cropState.srcImage;
    if (!img) return;
    const rad = (cropState.rotation * Math.PI) / 180;
    ctx.save();
    ctx.translate(canvas.width / 2 + cropState.panX, canvas.height / 2 + cropState.panY);
    ctx.rotate(rad);
    ctx.scale(cropState.zoom, cropState.zoom);
    const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
    ctx.drawImage(img, (-img.width * scale) / 2, (-img.height * scale) / 2, img.width * scale, img.height * scale);
    ctx.restore();
  }, [canvasRef]);

  const initializeCrop = useCallback(
    (fileInput: HTMLInputElement | null) => {
      const file = fileInput?.files?.[0];
      const canvas = canvasRef.current;
      if (!file || !canvas) return;
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(img.src);
        cropState.srcImage = img;
        cropState.zoom = 1;
        cropState.panX = 0;
        cropState.panY = 0;
        cropState.rotation = 0;
        setCropMode(true);
        setCanvasTitle('裁剪模式: 可用鼠标/触摸，缩放移动旋转图片');
        updateTransform();
      };
      img.src = URL.createObjectURL(file);
    },
    [canvasRef, setCanvasTitle, updateTransform],
  );

  const finishCrop = useCallback(
    (onDone: () => void) => {
      setCropMode(false);
      onDone();
    },
    [],
  );

  const resetStates = useCallback(
    (resetRotation = true) => {
      cropState.zoom = 1;
      cropState.panX = 0;
      cropState.panY = 0;
      if (resetRotation) cropState.rotation = 0;
      updateTransform();
    },
    [updateTransform],
  );

  const handleZoom = useCallback(
    (e: { preventDefault: () => void; deltaY: number }) => {
      e.preventDefault();
      cropState.zoom = Math.max(0.1, Math.min(10, cropState.zoom * (e.deltaY > 0 ? 1 / 1.1 : 1.1)));
      updateTransform();
    },
    [updateTransform],
  );

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      handleZoom(e);
    },
    [handleZoom],
  );

  const handleMouseDown = useCallback((e: MouseEvent) => {
    if (e.button === 2 || e.altKey) {
      cropState.isRotating = true;
    } else {
      cropState.isPanning = true;
    }
    cropState.lastX = e.clientX;
    cropState.lastY = e.clientY;
  }, []);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (cropState.isPanning) {
        cropState.panX += e.clientX - cropState.lastX;
        cropState.panY += e.clientY - cropState.lastY;
        cropState.lastX = e.clientX;
        cropState.lastY = e.clientY;
        updateTransform();
      } else if (cropState.isRotating) {
        cropState.rotation += e.clientX - cropState.lastX;
        cropState.lastX = e.clientX;
        cropState.lastY = e.clientY;
        updateTransform();
      }
    },
    [updateTransform],
  );

  const handleMouseUp = useCallback(() => {
    cropState.isPanning = false;
    cropState.isRotating = false;
  }, []);

  const handleTouchStart = useCallback((e: TouchEvent) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      const t = e.touches[0];
      cropState.isPanning = true;
      cropState.lastX = t.clientX;
      cropState.lastY = t.clientY;
    } else if (e.touches.length === 2) {
      const [t1, t2] = [e.touches[0], e.touches[1]];
      cropState.pinchDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      cropState.pinchZoom = cropState.zoom;
    }
  }, []);

  const handleTouchMove = useCallback(
    (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 1 && cropState.isPanning) {
        const t = e.touches[0];
        cropState.panX += t.clientX - cropState.lastX;
        cropState.panY += t.clientY - cropState.lastY;
        cropState.lastX = t.clientX;
        cropState.lastY = t.clientY;
        updateTransform();
      } else if (e.touches.length === 2 && cropState.pinchDist > 0) {
        const [t1, t2] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        cropState.zoom = Math.max(0.1, Math.min(10, (cropState.pinchZoom * dist) / cropState.pinchDist));
        updateTransform();
      }
    },
    [updateTransform],
  );

  const handleTouchEnd = useCallback(() => {
    cropState.isPanning = false;
    cropState.pinchDist = 0;
  }, []);

  const rotate = useCallback(
    (deg: number) => {
      cropState.rotation += deg;
      updateTransform();
    },
    [updateTransform],
  );

  const pan = useCallback(
    (dx: number, dy: number) => {
      cropState.panX += dx;
      cropState.panY += dy;
      updateTransform();
    },
    [updateTransform],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      cropState.zoom = Math.max(0.1, Math.min(10, cropState.zoom * factor));
      updateTransform();
    },
    [updateTransform],
  );

  return {
    cropMode,
    enterCropMode: () => setCropMode(true),
    exitCropMode: () => setCropMode(false),
    isCropMode,
    initializeCrop,
    finishCrop,
    updateTransform,
    resetStates,
    handleZoom,
    handleWheel,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    rotate,
    pan,
    zoomBy,
  };
}
