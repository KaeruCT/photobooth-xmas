export type Anchor = 'forehead' | 'eyes' | 'upperLip' | 'chin' | 'nose';
export interface Point { x: number; y: number }
export interface PropPlacement { center: Point; width: number; rotation: number }

const anchorIndices: Record<Anchor, number> = {
  forehead: 10,
  eyes: 168,
  upperLip: 164,
  chin: 152,
  nose: 1,
};
const referenceIndices: Record<Anchor, readonly [number, number]> = {
  forehead: [234, 454],
  eyes: [33, 263],
  upperLip: [234, 454],
  chin: [234, 454],
  nose: [234, 454],
};
export function placeProp(
  landmarks: Point[],
  anchor: Anchor,
  widthScale: number,
  offsetY: number,
  mirrored: boolean,
  imageWidth: number,
  imageHeight: number,
): PropPlacement | null {
  const leftEye = landmarks[33], rightEye = landmarks[263];
  const forehead = landmarks[10], chin = landmarks[152];
  const point = landmarks[anchorIndices[anchor]];
  const [leftIndex, rightIndex] = referenceIndices[anchor];
  const left = landmarks[leftIndex], right = landmarks[rightIndex];
  const required = [leftEye, rightEye, forehead, chin, point, left, right];
  if (required.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;

  // Distances are reflection-invariant; only position and tilt change sign.
  const width = Math.hypot((right.x - left.x) * imageWidth, (right.y - left.y) * imageHeight) * widthScale;
  const rotation = Math.atan2(
    (rightEye.y - leftEye.y) * imageHeight * (mirrored ? -1 : 1),
    (rightEye.x - leftEye.x) * imageWidth,
  );
  const faceHeight = Math.hypot((chin.x - forehead.x) * imageWidth, (chin.y - forehead.y) * imageHeight);
  const offset = offsetY * faceHeight;
  return {
    center: {
      x: (mirrored ? 1 - point.x : point.x) * imageWidth - Math.sin(rotation) * offset,
      y: point.y * imageHeight + Math.cos(rotation) * offset,
    },
    width,
    rotation,
  };
}
