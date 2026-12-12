import pdfmake from "pdfmake/build/pdfmake.min.js";
import { countryLanguage } from "@/lib/free-tools/countries";

// Roboto covers Latin, Greek and Cyrillic. Load a local subset for the
// selected market's other script, keeping English text in Roboto. A report
// can never choose a font URL.
const fonts: Record<
  string,
  { pattern: RegExp; load: () => Promise<{ default: string }> }
> = {
  ar: {
    pattern:
      /([\p{Script=Arabic}\u064b-\u065f]+(?: +[\p{Script=Arabic}\u064b-\u065f]+)*)/u,
    load: () =>
      import("@fontsource/tajawal/files/tajawal-arabic-400-normal.woff?inline"),
  },
  he: {
    pattern: /(\p{Script=Hebrew}+(?: +\p{Script=Hebrew}+)*)/u,
    load: () =>
      import("@fontsource/noto-sans-hebrew/files/noto-sans-hebrew-hebrew-400-normal.woff?inline"),
  },
  hy: {
    pattern: /(\p{Script=Armenian}+)/u,
    load: () =>
      import("@fontsource/noto-sans-armenian/files/noto-sans-armenian-armenian-400-normal.woff?inline"),
  },
  bn: {
    pattern: /([\p{Script=Bengali}\u200c\u200d]+)/u,
    load: () =>
      import("@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff?inline"),
  },
  th: {
    pattern: /(\p{Script=Thai}+)/u,
    load: () =>
      import("@fontsource/noto-sans-thai/files/noto-sans-thai-thai-400-normal.woff?inline"),
  },
  ja: {
    pattern:
      /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fb\u30fc\uff01-\uffef]+)/u,
    load: () =>
      import("@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-400-normal.woff?inline"),
  },
  ko: {
    pattern: /([\p{Script=Hangul}\p{Script=Han}]+)/u,
    load: () =>
      import("@fontsource/noto-sans-kr/files/noto-sans-kr-korean-400-normal.woff?inline"),
  },
  "zh-TW": {
    pattern:
      /([\p{Script=Han}\p{Script=Bopomofo}\u3000-\u303f\uff01-\uffef]+)/u,
    load: () =>
      import("@fontsource/noto-sans-tc/files/noto-sans-tc-chinese-traditional-400-normal.woff?inline"),
  },
};

const registered = new Set<string>();

export async function reportFont(locationCode: number) {
  const language = countryLanguage(locationCode);
  if (!language || !fonts[language]) return null;
  const { pattern, load } = fonts[language];
  if (!registered.has(language)) {
    const file = language + ".woff";
    const data = (await load()).default.split(",")[1];
    pdfmake.addVirtualFileSystem({ [file]: data });
    pdfmake.addFonts({
      [language]: {
        normal: file,
        bold: file,
        italics: file,
        bolditalics: file,
      },
    });
    registered.add(language);
  }
  // Keep RTL phrases together so pdfkit shapes and orders the whole phrase.
  return { language, pattern, noWrap: language === "ar" || language === "he" };
}
