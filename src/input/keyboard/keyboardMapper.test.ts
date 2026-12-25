import { describe, expect, it } from 'bun:test';

import {
  ESCAPE_ENABLED_SCREENS,
  MOVE_ENABLED_SCREENS,
  MOVEMENT_KEY_CASES,
  NON_MOVE_SCREENS,
} from '../testing/testData';
import { createKeyboardEvent } from '../testing/testUtils';
import { InputScreen, isMoveScreen } from '../types';
import { KeyboardActionType, resolveKeyboardEvent } from './keyboardMapper';

const UNMAPPED_KEY_CODES = [
  'Space',
  'Enter',
  'Tab',
  'KeyX',
  'toString',
  'constructor',
  'valueOf',
] as const;

describe('isMoveScreen', () => {
  for (const screen of MOVE_ENABLED_SCREENS) {
    it(`returns true for ${screen}`, () => {
      expect(isMoveScreen(screen)).toBe(true);
    });
  }

  for (const screen of NON_MOVE_SCREENS) {
    it(`returns false for ${screen}`, () => {
      expect(isMoveScreen(screen)).toBe(false);
    });
  }

  it('throws RangeError for an unknown InputScreen', () => {
    expect(() => isMoveScreen('unknown' as InputScreen)).toThrow(RangeError);
  });
});

describe('resolveKeyboardEvent', () => {
  for (const screen of MOVE_ENABLED_SCREENS) {
    for (const { code, expected } of MOVEMENT_KEY_CASES) {
      it(`maps ${code} to ${expected} on ${screen}`, () => {
        const decision = resolveKeyboardEvent(
          createKeyboardEvent({ code }),
          screen,
        );

        expect(decision).toEqual({
          preventDefault: true,
          action: { type: KeyboardActionType.MOVE, direction: expected },
        });
      });
    }
  }

  it('suppresses repeated movement keys while still preventing default scroll', () => {
    const moveRepeat = resolveKeyboardEvent(
      createKeyboardEvent({ code: 'ArrowDown', repeat: true }),
      InputScreen.PLAYING,
    );

    expect(moveRepeat).toEqual({ preventDefault: true, action: null });
  });

  for (const screen of [
    ...ESCAPE_ENABLED_SCREENS,
    InputScreen.HINT,
    InputScreen.TUTORIAL,
  ]) {
    it(`suppresses repeated Escape on ${screen}`, () => {
      const escapeRepeat = resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape', repeat: true }),
        screen,
      );

      expect(escapeRepeat).toEqual({ preventDefault: true, action: null });
    });
  }

  for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
    it(`ignores movement and Escape shortcuts when ${modifier} is held`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'KeyW', [modifier]: true }),
          InputScreen.PLAYING,
        ),
      ).toEqual({ preventDefault: false, action: null });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape', [modifier]: true }),
          InputScreen.PLAYING,
        ),
      ).toEqual({ preventDefault: false, action: null });
    });
  }

  it('ignores already defaultPrevented and IME composing events', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape', defaultPrevented: true }),
        InputScreen.PLAYING,
      ),
    ).toEqual({ preventDefault: false, action: null });

    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'ArrowUp', isComposing: true }),
        InputScreen.PLAYING,
      ),
    ).toEqual({ preventDefault: false, action: null });
  });

  for (const screen of ESCAPE_ENABLED_SCREENS) {
    it(`routes Escape to BACK_TO_MENU on ${screen}`, () => {
      const decision = resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        screen,
      );

      expect(decision).toEqual({
        preventDefault: true,
        action: { type: KeyboardActionType.BACK_TO_MENU },
      });
    });
  }

  it('routes Escape to DISMISS_OVERLAY on HINT', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        InputScreen.HINT,
      ),
    ).toEqual({
      preventDefault: true,
      action: { type: KeyboardActionType.DISMISS_OVERLAY },
    });
  });

  it('routes Escape to EXIT_TUTORIAL on TUTORIAL', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        InputScreen.TUTORIAL,
      ),
    ).toEqual({
      preventDefault: true,
      action: { type: KeyboardActionType.EXIT_TUTORIAL },
    });
  });

  it('ignores Escape when already on MAIN_MENU', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        InputScreen.MAIN_MENU,
      ),
    ).toEqual({ preventDefault: false, action: null });
  });

  for (const screen of NON_MOVE_SCREENS) {
    for (const { code } of MOVEMENT_KEY_CASES) {
      it(`suppresses ${code} on ${screen}`, () => {
        expect(
          resolveKeyboardEvent(createKeyboardEvent({ code }), screen),
        ).toEqual({ preventDefault: false, action: null });
      });
    }
  }

  for (const code of UNMAPPED_KEY_CODES) {
    it(`ignores unmapped or prototype key code ${code}`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code }),
          InputScreen.PLAYING,
        ),
      ).toEqual({ preventDefault: false, action: null });
    });
  }

  it('rejects unknown runtime InputScreen for both move and Escape keys', () => {
    const unknownScreen = 'unknown' as InputScreen;

    expect(() =>
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'ArrowRight' }),
        unknownScreen,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        unknownScreen,
      ),
    ).toThrow(RangeError);
  });
});
