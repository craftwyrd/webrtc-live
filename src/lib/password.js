// 与后端 server/auth.js 保持一致：仅可见 ASCII 字符和空格
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128
export const PASSWORD_HINT = '8–128 位英文字母、数字或英文符号'

const PATTERN = /^[\x20-\x7E]{8,128}$/

/** 返回错误提示；合法时返回空字符串 */
export function passwordError(value) {
  if (value.length < PASSWORD_MIN || value.length > PASSWORD_MAX)
    return `密码需要 ${PASSWORD_MIN}–${PASSWORD_MAX} 个字符`
  if (!PATTERN.test(value)) return '密码只能包含英文字母、数字、空格和英文符号，不能有中文或全角字符'
  return ''
}
