import { FaceLandmarker, FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
export interface Models { segmenter: ImageSegmenter; landmarker: FaceLandmarker }
export function closeModels(models: Models | null) {
  models?.segmenter.close(); models?.landmarker.close();
}
export async function loadModels(isCurrent: () => boolean = () => true): Promise<Models> {
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  if (!isCurrent()) throw new DOMException('Startup cancelled', 'AbortError');
  for (const delegate of ['GPU', 'CPU'] as const) {
    let segmenter: ImageSegmenter | undefined;
    try {
      segmenter = await ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/models/selfie_segmenter.tflite', delegate },
        runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
      });
      if (!isCurrent()) throw new DOMException('Startup cancelled', 'AbortError');
      const landmarker = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/models/face_landmarker.task', delegate },
        runningMode: 'VIDEO', numFaces: 4,
      });
      if (!isCurrent()) {
        landmarker.close();
        throw new DOMException('Startup cancelled', 'AbortError');
      }
      return { segmenter, landmarker };
    } catch (error) {
      segmenter?.close();
      if (!isCurrent() || delegate === 'CPU') throw error;
    }
  }
  throw new Error('Models unavailable');
}
