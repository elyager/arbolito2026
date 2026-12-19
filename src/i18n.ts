import esRaw from './locales/es.json';
import {
  buildCopy,
  Copy,
  formatLanguageOption,
  isRtlLocale,
  isValidLocale,
  LanguageMeta,
  LANGUAGES,
  Locale,
  LocaleStrings,
} from './locales/meta';

export { formatLanguageOption, isRtlLocale, isValidLocale, LANGUAGES };
export type { Copy, LanguageMeta, Locale };

const DEFAULT_COPY: Copy = buildCopy(esRaw as LocaleStrings);

const copyCache = new Map<Locale, Copy>([['es', DEFAULT_COPY]]);

const localeModules = import.meta.glob<{ default: LocaleStrings }>([
  './locales/*.json',
  '!./locales/es.json',
]);

export function getCopy(locale: Locale): Copy {
  return copyCache.get(locale) ?? DEFAULT_COPY;
}

export async function loadLocale(locale: Locale): Promise<Copy> {
  const cached = copyCache.get(locale);
  if (cached) return cached;

  const loader = localeModules[`./locales/${locale}.json`];
  if (!loader) return DEFAULT_COPY;

  const mod = await loader();
  const built = buildCopy(mod.default);
  copyCache.set(locale, built);
  return built;
}
