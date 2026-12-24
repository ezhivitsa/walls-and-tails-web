/**
 * Bun test preload cleaning up React Testing Library mounts after every test
 * (`tests/testingLibrary.ts`).
 */
import { afterEach } from 'bun:test';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});
