/**
 * Unit tests for localized semantic sound-toggle screen-reader announcement
 * formatting (`src/ui/utils/soundAnnouncement.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';

import { SoundAnnouncementKind } from '../types';
import { formatSoundAnnouncement } from './soundAnnouncement';

describe('formatSoundAnnouncement', () => {
  it('formats null, ON, and OFF sound announcements cleanly in Locale.EN and Locale.RU', () => {
    expect(formatSoundAnnouncement(null)).toBe('');
    expect(formatSoundAnnouncement(SoundAnnouncementKind.ON)).toBe(
      'Sound effects on',
    );
    expect(formatSoundAnnouncement(SoundAnnouncementKind.OFF)).toBe(
      'Sound effects off',
    );

    expect(formatSoundAnnouncement(null, Locale.RU)).toBe('');
    expect(formatSoundAnnouncement(SoundAnnouncementKind.ON, Locale.RU)).toBe(
      'Звуковые эффекты включены',
    );
    expect(formatSoundAnnouncement(SoundAnnouncementKind.OFF, Locale.RU)).toBe(
      'Звуковые эффекты выключены',
    );
  });

  it('rejects unsupported locales upfront across null, ON, and OFF', () => {
    const invalidLocale = 'fr' as Locale;
    expect(() => formatSoundAnnouncement(null, invalidLocale)).toThrow(
      RangeError,
    );
    expect(() =>
      formatSoundAnnouncement(SoundAnnouncementKind.ON, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      formatSoundAnnouncement(SoundAnnouncementKind.OFF, invalidLocale),
    ).toThrow(RangeError);
  });

  it('rejects unknown SoundAnnouncementKind values with RangeError', () => {
    expect(() =>
      formatSoundAnnouncement('muted' as SoundAnnouncementKind),
    ).toThrow(RangeError);
    expect(() =>
      formatSoundAnnouncement('muted' as SoundAnnouncementKind, Locale.RU),
    ).toThrow(RangeError);
  });
});
