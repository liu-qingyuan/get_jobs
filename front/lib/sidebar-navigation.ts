/**
 * 侧栏导航 UI read model。
 *
 * 本模块只拥有“侧栏显示哪些入口、哪个处于选中态”：它不发请求、不创建 task、
 * 不授予动作，也不启动任何平台执行器。页面只从这里读取入口与链接。
 *
 * “岗位审核”和六个平台入口同级；渠道深链仍属于审核页。
 *
 * 保持零依赖、纯函数，便于 Node 直接执行测试（Node 25 类型剥离）。
 */

export type SidebarEntryId =
  | 'review'
  | 'boss'
  | 'liepin'
  | 'job51'
  | 'zhilian'
  | 'offertoday'
  | 'jobsdb'

export interface SidebarEntry {
  id: SidebarEntryId
  label: string
  href: string
}

/** 审核页路径；侧栏“岗位审核”与渠道深链都以它为目标。 */
export const SIDEBAR_REVIEW_PATH = '/workbench'

/** 四个配置页里唯一的站内审核入口文案。 */
export const PLATFORM_REVIEW_LINK_LABEL = '查看该平台岗位'

/** 只读审核页支持的四个配置平台渠道，canonical 51job token 是 JOB51。 */
export const PLATFORM_REVIEW_CHANNELS = ['BOSS', 'LIEPIN', 'JOB51', 'ZHILIAN'] as const
export type PlatformReviewChannel = (typeof PLATFORM_REVIEW_CHANNELS)[number]

function normalizePath(pathname?: string | null): string {
  const value = (pathname ?? '').trim().split(/[?#]/)[0]
  if (!value) return ''
  const trimmed = value.replace(/\/+$/, '')
  return trimmed || '/'
}

/**
 * 纯函数：七个同级入口按固定顺序各出现一次。每次返回新数组与新对象，
 * 调用方修改返回值不会污染下一次展示。
 */
export function sidebarEntries(): SidebarEntry[] {
  return [
    { id: 'review', label: '岗位审核', href: SIDEBAR_REVIEW_PATH },
    { id: 'boss', label: 'Boss', href: '/boss' },
    { id: 'liepin', label: 'Liepin', href: '/liepin' },
    { id: 'job51', label: '51job', href: '/51job' },
    { id: 'zhilian', label: 'Zhilian', href: '/zhilian' },
    { id: 'offertoday', label: 'OfferToday', href: '/offertoday' },
    { id: 'jobsdb', label: 'JobsDB', href: '/jobsdb' },
  ]
}

/**
 * 配置页的“查看该平台岗位”链接。只拼站内 URL，不携带授权、任务或执行参数。
 */
export function platformReviewHref(channel: PlatformReviewChannel): string {
  return `${SIDEBAR_REVIEW_PATH}?channel=${channel}`
}

/** 旧审核深链按路径选中岗位审核，旧分析子页选中所属平台。 */
export function isSidebarEntryActive(entry: SidebarEntry, pathname?: string | null): boolean {
  const path = normalizePath(pathname)
  return path === entry.href || path.startsWith(`${entry.href}/`)
}

/** 当前最多一个入口处于选中态；兼容页（/platforms）等不返回任何入口。 */
export function activeSidebarEntryId(pathname?: string | null): SidebarEntryId | null {
  return sidebarEntries().find(item => isSidebarEntryActive(item, pathname))?.id ?? null
}
