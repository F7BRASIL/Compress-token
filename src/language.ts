/** Idioma das mensagens: português em sistema em português, inglês no resto. COMPRESS_TOKEN_LANG=pt|en força. */
const locale = process.env.COMPRESS_TOKEN_LANG || Intl.DateTimeFormat().resolvedOptions().locale;
const portuguese = /^pt/i.test(locale);

export const t = (pt: string, en: string): string => (portuguese ? pt : en);

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return value.toLocaleString(portuguese ? 'pt-BR' : 'en-US', options);
}
