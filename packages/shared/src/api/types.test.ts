/**
 * Unit tests for shared API route constants, enums, and `isApiPath` matching
 * (`packages/shared/src/api/types.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  API_HEALTH_PATH,
  API_PREFIX,
  API_SERVICE_NAME,
  ApiErrorCode,
  HealthStatus,
  isApiPath,
} from './types';

describe('shared API contracts', () => {
  it('defines canonical route constants and string enums', () => {
    expect(API_PREFIX).toBe('/api');
    expect(API_HEALTH_PATH).toBe('/api/health');
    expect(API_SERVICE_NAME).toBe('walls-and-tails');
    expect(String(HealthStatus.OK)).toBe('ok');
    expect(String(ApiErrorCode.NOT_FOUND)).toBe('not_found');
    expect(String(ApiErrorCode.METHOD_NOT_ALLOWED)).toBe('method_not_allowed');
    expect(String(ApiErrorCode.INTERNAL_ERROR)).toBe('internal_error');
  });

  it('matches /api and /api/* without matching sibling prefixes', () => {
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/api/')).toBe(true);
    expect(isApiPath('/api/health')).toBe(true);
    expect(isApiPath('/api/v1/leaderboards')).toBe(true);

    expect(isApiPath('/')).toBe(false);
    expect(isApiPath('/apiv2')).toBe(false);
    expect(isApiPath('/api-docs')).toBe(false);
    expect(isApiPath('/assets/api.js')).toBe(false);
    expect(isApiPath('/API/health')).toBe(false);
  });
});
