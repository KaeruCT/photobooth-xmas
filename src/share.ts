import { reportFailure } from './monitoring';
export async function savePhoto(file: File, nav: Pick<Navigator, 'share' | 'canShare'>, download: () => void): Promise<'saved' | 'cancelled' | 'downloaded'> {
  try {
    if (nav.canShare?.({ files: [file] }) && nav.share) {
      await nav.share({ files: [file] });
      return 'saved';
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
    reportFailure('share', error);
  }
  download();
  return 'downloaded';
}
