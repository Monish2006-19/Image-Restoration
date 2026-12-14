function validateMaxSide(maxSide: number): void {
  if (!Number.isFinite(maxSide) || maxSide <= 0) {
    throw new RangeError("maxSide must be a positive finite number.");
  }
}

export function makeAnalysisImage(
  imageData: ImageData,
  maxSide = 1024,
): ImageData {
  validateMaxSide(maxSide);

  const { width, height, data } = imageData;
  if (width <= maxSide && height <= maxSide) {
    return new ImageData(new Uint8ClampedArray(data), width, height);
  }

  const scale = maxSide / Math.max(width, height);
  const targetWidth = Math.max(1, Math.floor(width * scale));
  const targetHeight = Math.max(1, Math.floor(height * scale));
  const output = new Uint8ClampedArray(targetWidth * targetHeight * 4);

  for (let y = 0; y < targetHeight; y += 1) {
    const top = (y * height) / targetHeight;
    const bottom = ((y + 1) * height) / targetHeight;
    const firstSourceY = Math.floor(top);
    const lastSourceY = Math.ceil(bottom);

    for (let x = 0; x < targetWidth; x += 1) {
      const left = (x * width) / targetWidth;
      const right = ((x + 1) * width) / targetWidth;
      const firstSourceX = Math.floor(left);
      const lastSourceX = Math.ceil(right);
      const accumulated = [0, 0, 0, 0];
      let totalArea = 0;

      for (let sourceY = firstSourceY; sourceY < lastSourceY; sourceY += 1) {
        const verticalWeight =
          Math.min(bottom, sourceY + 1) - Math.max(top, sourceY);
        for (let sourceX = firstSourceX; sourceX < lastSourceX; sourceX += 1) {
          const horizontalWeight =
            Math.min(right, sourceX + 1) - Math.max(left, sourceX);
          const area = horizontalWeight * verticalWeight;
          const sourceOffset = (sourceY * width + sourceX) * 4;
          for (let channel = 0; channel < 4; channel += 1) {
            accumulated[channel] =
              (accumulated[channel] ?? 0) +
              (data[sourceOffset + channel] ?? 0) * area;
          }
          totalArea += area;
        }
      }

      const targetOffset = (y * targetWidth + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        output[targetOffset + channel] = Math.round(
          (accumulated[channel] ?? 0) / totalArea,
        );
      }
    }
  }

  return new ImageData(output, targetWidth, targetHeight);
}
