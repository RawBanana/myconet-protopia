/** instance/config.jsonc › "growth": our website, and the pages a link usually goes to (scripts/instance.mjs) */
export interface GrowthPage { name: string; url: string }
interface Config { site: string; hosts: string[]; pages: GrowthPage[] }
export const GROWTH: Config | null = (() => { try { return JSON.parse(process.env.NEXT_PUBLIC_GROWTH || 'null') as Config | null } catch { return null } })()
