/** Image decoding helpers for Smart Map Import and reference images. */
import type { RasterImage } from '@eden/core';

export async function decodeImage(bytes: ArrayBuffer, mime: string): Promise<{ raster: RasterImage; bitmap: ImageBitmap | HTMLImageElement }> {
  const blob = new Blob([bytes], { type: mime || 'image/png' });
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await createImageBitmap(blob);
  } catch {
    source = await loadImageElement(blob);
  }
  const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!w || !h) throw new Error('The image has no pixels.');
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot read image pixels (no 2D canvas).');
  ctx.drawImage(source, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  return { raster: { width: w, height: h, data }, bitmap: source };
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This file could not be read as an image. Supported formats: PNG, JPEG, WebP, GIF, BMP, SVG.'));
    img.src = url;
  });
}

const imageCache = new Map<string, Promise<HTMLImageElement>>();

/** Load (and cache) an HTMLImageElement for drawing on canvases. */
export function loadImageUrl(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image failed to load'));
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}

export const SUPPORTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml';
