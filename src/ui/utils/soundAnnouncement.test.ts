/**
 * Unit tests for semantic sound-toggle screen-reader announcement formatting
 * (`src/ui/utils/soundAnnouncement.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { SoundAnnouncementKind } from '../types';
import { formatSoundAnnouncement } from './soundAnnouncement';

describe('formatSoundAnnouncement', () => {
  it('formats null, ON, and OFF sound announcements cleanly', () => {
    expect(formatSoundAnnouncement(null)).toBe('');
    expect(formatSoundAnnouncement(SoundAnnouncementKind.ON)).toBe(
      'Sound effects on',
    );
    expect(formatSoundAnnouncement(SoundAnnouncementKind.OFF)).toBe(
      'Sound effects off',
    );
  });

  it('rejects unknown SoundAnnouncementKind values with RangeError', () => {
    expect(() =>
      formatSoundAnnouncement('muted' as SoundAnnouncementKind),
    ).toThrow(RangeError);
  });
});
