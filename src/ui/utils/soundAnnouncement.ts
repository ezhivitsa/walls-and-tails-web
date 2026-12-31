/**
 * Presentation formatter turning semantic `SoundAnnouncementKind` values into
 * polite screen-reader announcement text (`src/ui/utils/`).
 */
import { SoundAnnouncementKind } from '../types';

/** Formats a semantic sound-toggle announcement kind for `role="status"`. */
export function formatSoundAnnouncement(
  kind: SoundAnnouncementKind | null,
): string {
  if (kind === null) {
    return '';
  }
  switch (kind) {
    case SoundAnnouncementKind.ON:
      return 'Sound effects on';
    case SoundAnnouncementKind.OFF:
      return 'Sound effects off';
    default: {
      const unexpected: never = kind;
      throw new RangeError(
        `Unexpected sound announcement kind: ${String(unexpected)}`,
      );
    }
  }
}
