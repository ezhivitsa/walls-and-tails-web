import { describe, expect, it } from 'bun:test';

import {
  ESCAPE_ENABLED_SCREENS,
  MOVEMENT_KEY_CASES,
  NON_PLAYING_SCREENS,
} from '../testing/testData';
import { createKeyboardEvent } from '../testing/testUtils';
import { InputScreen } from '../types';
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

describe('resolveKeyboardEvent', () => {
  for (const { code, expected } of MOVEMENT_KEY_CASES) {
    it(`maps ${code} to ${expected} while PLAYING`, () => {
      const decision = resolveKeyboardEvent(
        createKeyboardEvent({ code }),
        InputScreen.PLAYING,
      );

      expect(decision).toEqual({
        preventDefault: true,
        action: { type: KeyboardActionType.MOVE, direction: expected },
      });
    });
  }

  it('suppresses auto-repeat while still preventing default scroll', () => {
    const moveRepeat = resolveKeyboardEvent(
      createKeyboardEvent({ code: 'ArrowDown', repeat: true }),
      InputScreen.PLAYING,
    );
    expect(moveRepeat).toEqual({ preventDefault: true, action: null });

    const escapeRepeat = resolveKeyboardEvent(
      createKeyboardEvent({ code: 'Escape', repeat: true }),
      InputScreen.PLAYING,
    );
    expect(escapeRepeat).toEqual({ preventDefault: true, action: null });
  });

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

  it('ignores Escape when already on MAIN_MENU', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape' }),
        InputScreen.MAIN_MENU,
      ),
    ).toEqual({ preventDefault: false, action: null });
  });

  for (const screen of NON_PLAYING_SCREENS) {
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
