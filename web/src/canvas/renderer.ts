/**
 * 画布元素渲染器（等价移植自 epdiy.cn 上位机 H1 类）
 * 支持 text / line / rect / circle / ellipse / image / polygon / path
 */
import { applyDither } from '../image/dither';
import { packImageData, unpackImageData } from '../image/encode';

export interface CanvasElement {
  type: string;
  x?: number;
  y?: number;
  text?: string;
  font?: string;
  color?: string;
  align?: string;
  baseline?: string;
  bold?: boolean;
  italic?: boolean;
  maxWidth?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  width?: number;
  height?: number;
  fill?: boolean;
  strokeWidth?: number;
  radius?: number;
  radiusX?: number;
  radiusY?: number;
  rotation?: number;
  dash?: number[] | null;
  lineCap?: string;
  lineJoin?: string;
  src?: string;
  dither?: { algorithm?: string; strength?: number; mode?: string };
  points?: { x: number; y: number }[];
  d?: string;
}

export class ElementRenderer {
  width: number;
  height: number;

  constructor(
    private ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ) {
    this.width = width;
    this.height = height;
  }

  async renderElement(el: CanvasElement): Promise<void> {
    if (!el.type) return;
    switch (el.type.toLowerCase()) {
      case 'text':
        this.renderText(el);
        break;
      case 'line':
        this.renderLine(el);
        break;
      case 'rect':
      case 'rectangle':
        this.renderRectangle(el);
        break;
      case 'circle':
        this.renderCircle(el);
        break;
      case 'ellipse':
        this.renderEllipse(el);
        break;
      case 'image':
        await this.renderImage(el);
        break;
      case 'polygon':
        this.renderPolygon(el);
        break;
      case 'path':
        this.renderPath(el);
        break;
      default:
        console.warn('Unknown element type:', el.type);
    }
  }

  private renderText(el: CanvasElement): void {
    const { x = 0, y = 0, text = '', font = '16px Arial', color = '#000000', align = 'left', baseline = 'alphabetic', bold = false, italic = false, maxWidth } = el;
    this.ctx.save();
    let style = '';
    if (italic) style += 'italic ';
    if (bold) style += 'bold ';
    this.ctx.font = style + font;
    this.ctx.fillStyle = color;
    this.ctx.textAlign = align as CanvasTextAlign;
    this.ctx.textBaseline = baseline as CanvasTextBaseline;
    if (maxWidth !== undefined) this.ctx.fillText(text, x, y, maxWidth);
    else this.ctx.fillText(text, x, y);
    this.ctx.restore();
  }

  private renderLine(el: CanvasElement): void {
    const { x1 = 0, y1 = 0, x2 = 0, y2 = 0, color = '#000000', width = 1, dash = null, lineCap = 'round', lineJoin = 'round' } = el;
    this.ctx.save();
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = width;
    this.ctx.lineCap = lineCap as CanvasLineCap;
    this.ctx.lineJoin = lineJoin as CanvasLineJoin;
    if (dash && Array.isArray(dash)) this.ctx.setLineDash(dash);
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
    this.ctx.restore();
  }

  private renderRectangle(el: CanvasElement): void {
    const { x = 0, y = 0, width = 0, height = 0, color = '#000000', fill = false, strokeWidth = 1, radius = 0 } = el;
    this.ctx.save();
    if (radius > 0) {
      this.ctx.beginPath();
      this.ctx.moveTo(x + radius, y);
      this.ctx.lineTo(x + width - radius, y);
      this.ctx.arcTo(x + width, y, x + width, y + radius, radius);
      this.ctx.lineTo(x + width, y + height - radius);
      this.ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
      this.ctx.lineTo(x + radius, y + height);
      this.ctx.arcTo(x, y + height, x, y + height - radius, radius);
      this.ctx.lineTo(x, y + radius);
      this.ctx.arcTo(x, y, x + radius, y, radius);
      this.ctx.closePath();
      if (fill) {
        this.ctx.fillStyle = color;
        this.ctx.fill();
      } else {
        this.ctx.strokeStyle = color;
        this.ctx.lineWidth = strokeWidth;
        this.ctx.stroke();
      }
    } else if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(x, y, width, height);
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.strokeRect(x, y, width, height);
    }
    this.ctx.restore();
  }

  private renderCircle(el: CanvasElement): void {
    const { x = 0, y = 0, radius = 0, color = '#000000', fill = false, strokeWidth = 1 } = el;
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, 2 * Math.PI);
    if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fill();
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private renderEllipse(el: CanvasElement): void {
    const { x = 0, y = 0, radiusX = 0, radiusY = 0, rotation = 0, color = '#000000', fill = false, strokeWidth = 1 } = el;
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, radiusX, radiusY, (rotation * Math.PI) / 180, 0, 2 * Math.PI);
    if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fill();
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private renderImage(el: CanvasElement): Promise<void> {
    const { x = 0, y = 0, width, height, src, dither } = el;
    if (!src) {
      console.warn('Image element missing src');
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const w = width !== undefined ? width : img.width;
        const h = height !== undefined ? height : img.height;
        if (dither && dither.algorithm && dither.algorithm !== 'none' && (dither.strength ?? 0) > 0) {
          const tmp = document.createElement('canvas');
          tmp.width = w;
          tmp.height = h;
          const tctx = tmp.getContext('2d');
          if (tctx) {
            tctx.drawImage(img, 0, 0, w, h);
            const id = tctx.getImageData(0, 0, w, h);
            const alg = dither.algorithm || 'floydSteinberg';
            const strength = dither.strength !== undefined ? dither.strength : 1;
            const mode = dither.mode || 'BW';
            const dithered = applyDither(id, alg, strength, mode);
            const packed = packImageData(dithered, mode);
            const back = unpackImageData(packed, w, h, mode);
            tctx.putImageData(back, 0, 0);
            this.ctx.drawImage(tmp, x, y, w, h);
          }
        } else {
          this.ctx.drawImage(img, x, y, w, h);
        }
        resolve();
      };
      img.onerror = () => {
        console.warn('Failed to load image:', src);
        resolve();
      };
      img.src = src;
    });
  }

  private renderPolygon(el: CanvasElement): void {
    const { points = [], color = '#000000', fill = false, strokeWidth = 1 } = el;
    if (!Array.isArray(points) || points.length < 2) return;
    this.ctx.save();
    this.ctx.beginPath();
    this.ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) this.ctx.lineTo(points[i].x, points[i].y);
    this.ctx.closePath();
    if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fill();
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private renderPath(el: CanvasElement): void {
    const { d = '', color = '#000000', fill = false, strokeWidth = 1 } = el;
    if (!d) return;
    this.ctx.save();
    const path = new Path2D(d);
    if (fill) {
      this.ctx.fillStyle = color;
      this.ctx.fill(path);
    } else {
      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = strokeWidth;
      this.ctx.stroke(path);
    }
    this.ctx.restore();
  }
}
