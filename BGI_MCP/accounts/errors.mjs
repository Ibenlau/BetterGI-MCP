export class AccountError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}

// 当前登录的号没存过，先问用户。why：继续的话它会怎样。unsure：同一局里换过号，这时候存也会被拒，要先重开游戏
export const unsavedLogin = (why, unsure, details) => new AccountError("UNSAVED_LOGIN", unsure
  ? `这次开游戏以后换过号，认不准现在是哪个号，${why}要留就关掉游戏，重新打开并进到大世界，认出来以后再来一次；确定不要它再加 --discard-unsaved`
  : `当前登录的号还没保存过（多半是在游戏里新登的号），${why}要留就先存下来（capture）；确定不要它再加 --discard-unsaved`, details);
