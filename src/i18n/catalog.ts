/**
 * Static compile-time-verified message catalog registry (`src/i18n/catalog.ts`).
 *
 * Uses a static `Record<Locale, MessageCatalog>` with zero dynamic `import()`
 * chunks so missing keys fail at compile time and the single-bundle offline
 * PWA build guard stays green.
 */
import { assertSupportedLocale } from './localeMetadata';
import { DE_MESSAGES } from './locales/de';
import { EN_MESSAGES } from './locales/en';
import { ES_MESSAGES } from './locales/es';
import { FR_MESSAGES } from './locales/fr';
import { PT_MESSAGES } from './locales/pt';
import { RU_MESSAGES } from './locales/ru';
import { Locale, type MessageCatalog } from './types';

const MESSAGE_CATALOGS: Readonly<Record<Locale, MessageCatalog>> = {
  [Locale.EN]: EN_MESSAGES,
  [Locale.RU]: RU_MESSAGES,
  [Locale.ES]: ES_MESSAGES,
  [Locale.PT]: PT_MESSAGES,
  [Locale.DE]: DE_MESSAGES,
  [Locale.FR]: FR_MESSAGES,
};

/** Returns the complete `MessageCatalog` for a validated `Locale`. */
export function getMessages(locale: Locale): MessageCatalog {
  assertSupportedLocale(locale);
  return MESSAGE_CATALOGS[locale];
}
