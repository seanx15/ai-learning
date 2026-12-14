/** 读根元素上的主题变量；主题切换后重新读取，画布据此重画。 */
export function readColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}
