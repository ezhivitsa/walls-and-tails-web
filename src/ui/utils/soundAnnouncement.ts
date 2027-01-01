/**
 * Presentation formatter turning semantic `SoundAnnouncementKind` values into
 * localized polite screen-reader announcement text (`src/ui/utils/`).
 */
import { DEFAULT_LOCALE, getMessages, type Locale } from 'src/i18n';

import { SoundAnnouncementKind } from '../types';

/** Formats a semantic sound-toggle announcement kind for `role="status"`. */
export function formatSoundAnnouncement(
  kind: SoundAnnouncementKind | null,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const { sound } = getMessages(locale);
  if (kind === null) {
    return '';
  }
  switch (kind) {
    case SoundAnnouncementKind.ON:
      return sound.announcementOn;
    case SoundAnnouncementKind.OFF:
      return sound.announcementOff;
    default: {
      const unexpected: never = kind;
      throw new RangeError(
        `Unexpected sound announcement kind: ${String(unexpected)}`,
      );
    }
  }
}
