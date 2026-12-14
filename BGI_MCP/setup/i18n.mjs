// 界面语言：选语言、取文案、认“确定”。文案按语言放在 lang-*.mjs 里，四个文件的条目和占位符必须一致（test.mjs 会查）。
// 程序的判断一律用代码里的值（状态码、动作名、错误码），翻译后的文字只拿来显示。
import zhHans from "./lang-zh-Hans.mjs";
import zhHant from "./lang-zh-Hant.mjs";
import en from "./lang-en.mjs";
import ja from "./lang-ja.mjs";

export const MESSAGES = { "zh-Hans": zhHans, "zh-Hant": zhHant, en, ja };
export const LANGS = Object.keys(MESSAGES);
/** 各语言用自己的文字写自己的名字，菜单里切换语言时显示。 */
export const LANG_NAMES = { "zh-Hans": "简体中文", "zh-Hant": "繁體中文", en: "English", ja: "日本語" };

/** 每种语言都认 y、yes；中文另认“是”，日文另认“はい”。 */
const YES = { "zh-Hans": ["是"], "zh-Hant": ["是"], en: [], ja: ["はい"] };

/**
 * 把 --lang 的值或系统的 locale 换成支持的四种之一：
 * 写明繁体（Hant），或者地区是台湾、香港、澳门的中文，用繁中；其余中文用简中；日文用日文；其他一律英文。
 */
export function pickLang(tag) {
  if (typeof tag !== "string" || !tag.trim()) return "en";
  let loc;
  try { loc = new Intl.Locale(tag.trim().replace(/_/g, "-")); } catch { return "en"; }
  if (loc.language === "ja") return "ja";
  if (loc.language !== "zh") return "en";
  if (loc.script === "Hant") return "zh-Hant";
  if (loc.script === "Hans") return "zh-Hans";
  return ["TW", "HK", "MO"].includes(loc.region) ? "zh-Hant" : "zh-Hans";
}

export function systemLocale() {
  try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return ""; }
}

let current = pickLang(systemLocale());

export const getLang = () => current;
export function setLang(lang) {
  if (!MESSAGES[lang]) throw new Error(`unknown language: ${lang}`);
  current = lang;
}

/** 取当前语言的一条文案，把 {名字} 换成 vars 里的值。 */
export function t(key, vars = {}) {
  const s = MESSAGES[current][key];
  if (s === undefined) throw new Error(`missing text: ${current}.${key}`);
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** 一条文案里的占位符名，测试用来核对四种语言一致。 */
export const placeholders = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

export function isYes(answer, lang = current) {
  if (typeof answer !== "string") return false;
  const a = answer.trim().toLowerCase();
  return a === "y" || a === "yes" || YES[lang].includes(a);
}

/**
 * 从命令行参数里取出 --lang（也认 --lang=xx），返回 { lang, rest }。lang 为 undefined 表示没写。
 * 写了 --lang 却没给值时，lang 为 null。
 */
export function takeLang(argv) {
  const rest = [];
  let lang;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--lang") { lang = i + 1 < argv.length && !argv[i + 1].startsWith("-") ? argv[++i] : null; continue; }
    if (a.startsWith("--lang=")) { lang = a.slice(7) || null; continue; }
    rest.push(a);
  }
  return { lang, rest };
}
