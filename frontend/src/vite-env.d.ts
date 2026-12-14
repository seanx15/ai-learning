/// <reference types="vite/client" />

/** .md 文件按 <!-- @name --> 标记切段，导入后得到 { name: html }。 */
declare module '*.md' {
  const sections: Record<string, string>
  export default sections
}
