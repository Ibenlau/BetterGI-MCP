// 环境问题的编号：分辨率、官方版冲突、权限这些不是程序出错，用户照着改设置就能好。
// 报错和警告带上编号和修法，AI 看到就一步步教用户，不用先提交反馈。
// 修法的两种语言在 ../setup/lang-*.mjs（E01.what、E01.fix），和体检共用；编号的总表在 ../setup/README.md。编号定了就不改、不挪作他用。
import { t } from "../setup/i18n.mjs";

/** 控制口和服务端的错误码对应哪个编号。 */
const CODES = {
  unsupported_resolution: "E01",
  other_instance: "E02",
  unavailable: "E03", not_ready: "E03",
  unknown_operation: "E04", unsupported_version: "E04",
  denied: "E05",
  game_not_running: "E06", game_not_attached: "E06", attach_failed: "E06", stopped_by_user: "E06",
  game_not_foreground: "E07",
  game_minimized: "E08",
  covered: "E09",
  user_stopped: "E10",
  key_not_bound: "E11",
  unsupported_game: "E13", not_supported: "E13",
  capture_failed: "E14",
  input_blocked: "E17",
  child_unavailable: "E18",
  no_foreground: "E19",
  game_other_desktop: "E20",
};

export const howToFix = (id) => `环境问题 ${id}：${t(`${id}.what`)}。修法：${t(`${id}.fix`)}`;

/** 一个错误对应的修法，不是环境问题时为 null。 */
export const fixFor = (error) => (Object.hasOwn(CODES, error?.code ?? "") ? howToFix(CODES[error.code]) : null);

const told = new Set();
/** 警告后面带的编号。每次看画面都可能带，所以修法只说一次，以后只写编号。 */
export function tag(id) {
  if (told.has(id)) return `（环境问题 ${id}）`;
  told.add(id);
  return `。${howToFix(id)}`;
}
