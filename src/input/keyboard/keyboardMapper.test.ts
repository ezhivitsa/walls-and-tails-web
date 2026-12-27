import { describe, expect, it } from 'bun:test';

import { MOVEMENT_KEY_CASES } from '../testing/testData';
import { createKeyboardEvent } from '../testing/testUtils';
import {
  KeyboardActionType,
  type KeyboardCapabilities,
  resolveKeyboardEvent,
} from './keyboardMapper';

const BOTH_ENABLED: KeyboardCapabilities = {
  moveEnabled: true,
  escapeEnabled: true,
};

const MOVE_ONLY: KeyboardCapabilities = {
  moveEnabled: true,
  escapeEnabled: false,
};

const ESCAPE_ONLY: KeyboardCapabilities = {
  moveEnabled: false,
  escapeEnabled: true,
};

const BOTH_DISABLED: KeyboardCapabilities = {
  moveEnabled: false,
  escapeEnabled: false,
};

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
  for (const capabilities of [BOTH_ENABLED, MOVE_ONLY]) {
    for (const { code, expected } of MOVEMENT_KEY_CASES) {
      it(`maps ${code} to ${expected} when moveEnabled is true (escape=${capabilities.escapeEnabled})`, () => {
        const decision = resolveKeyboardEvent(
          createKeyboardEvent({ code }),
          capabilities,
        );

        expect(decision).toEqual({
          preventDefault: true,
          action: { type: KeyboardActionType.MOVE, direction: expected },
        });
      });
    }
  }

  for (const capabilities of [ESCAPE_ONLY, BOTH_DISABLED]) {
    for (const { code } of MOVEMENT_KEY_CASES) {
      it(`suppresses ${code} when moveEnabled is false (escape=${capabilities.escapeEnabled})`, () => {
        expect(
          resolveKeyboardEvent(createKeyboardEvent({ code }), capabilities),
        ).toEqual({ preventDefault: false, action: null });
      });
    }
  }

  it('suppresses repeated movement keys while still preventing default scroll', () => {
    const moveRepeat = resolveKeyboardEvent(
      createKeyboardEvent({ code: 'ArrowDown', repeat: true }),
      BOTH_ENABLED,
    );
    const disabledRepeat = resolveKeyboardEvent(
      createKeyboardEvent({ code: 'ArrowDown', repeat: true }),
      ESCAPE_ONLY,
    );

    expect(moveRepeat).toEqual({ preventDefault: true, action: null });
    expect(disabledRepeat).toEqual({ preventDefault: false, action: null });
  });

  for (const capabilities of [BOTH_ENABLED, ESCAPE_ONLY]) {
    it(`routes Escape and suppresses repeated Escape when escapeEnabled is true (move=${capabilities.moveEnabled})`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape' }),
          capabilities,
        ),
      ).toEqual({
        preventDefault: true,
        action: { type: KeyboardActionType.ESCAPE },
      });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape', repeat: true }),
          capabilities,
        ),
      ).toEqual({ preventDefault: true, action: null });
    });
  }

  for (const capabilities of [MOVE_ONLY, BOTH_DISABLED]) {
    it(`ignores Escape and repeated Escape when escapeEnabled is false (move=${capabilities.moveEnabled})`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape' }),
          capabilities,
        ),
      ).toEqual({ preventDefault: false, action: null });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape', repeat: true }),
          capabilities,
        ),
      ).toEqual({ preventDefault: false, action: null });
    });
  }

  for (const capabilities of [
    BOTH_ENABLED,
    MOVE_ONLY,
    ESCAPE_ONLY,
    BOTH_DISABLED,
  ]) {
    it(`maps KeyM to TOGGLE_SOUND and suppresses repeats regardless of gates (move=${capabilities.moveEnabled}, escape=${capabilities.escapeEnabled})`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'KeyM' }),
          capabilities,
        ),
      ).toEqual({
        preventDefault: true,
        action: { type: KeyboardActionType.TOGGLE_SOUND },
      });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'KeyM', repeat: true }),
          capabilities,
        ),
      ).toEqual({ preventDefault: true, action: null });
    });
  }

  for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
    it(`ignores movement, Escape, and KeyM shortcuts when ${modifier} is held`, () => {
      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'KeyW', [modifier]: true }),
          BOTH_ENABLED,
        ),
      ).toEqual({ preventDefault: false, action: null });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'Escape', [modifier]: true }),
          BOTH_ENABLED,
        ),
      ).toEqual({ preventDefault: false, action: null });

      expect(
        resolveKeyboardEvent(
          createKeyboardEvent({ code: 'KeyM', [modifier]: true }),
          BOTH_ENABLED,
        ),
      ).toEqual({ preventDefault: false, action: null });
    });
  }

  it('ignores already defaultPrevented and IME composing events', () => {
    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'Escape', defaultPrevented: true }),
        BOTH_ENABLED,
      ),
    ).toEqual({ preventDefault: false, action: null });

    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'ArrowUp', isComposing: true }),
        BOTH_ENABLED,
      ),
    ).toEqual({ preventDefault: false, action: null });

    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'KeyM', defaultPrevented: true }),
        BOTH_ENABLED,
      ),
    ).toEqual({ preventDefault: false, action: null });

    expect(
      resolveKeyboardEvent(
        createKeyboardEvent({ code: 'KeyM', isComposing: true }),
        BOTH_ENABLED,
      ),
    ).toEqual({ preventDefault: false, action: null });
  });

  for (const code of UNMAPPED_KEY_CODES) {
    it(`ignores unmapped or prototype key code ${code}`, () => {
      expect(
        resolveKeyboardEvent(createKeyboardEvent({ code }), BOTH_ENABLED),
      ).toEqual({ preventDefault: false, action: null });
    });
  }
});
