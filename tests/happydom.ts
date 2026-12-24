/**
 * Bun test preload registering Happy DOM globals so React UI component tests
 * run cleanly alongside pure TypeScript unit tests (`tests/happydom.ts`).
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();
