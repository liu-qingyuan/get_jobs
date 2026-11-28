/**
 * 侧栏导航 UI read model。
 *
 * 本模块只拥有“侧栏显示哪些入口、哪个处于选中态”：它不发请求、不创建 task、
 * 不授予动作，也不启动任何平台执行器。页面只从这里读取入口与链接。
 *
 * “岗位审核”和一个平台入口同级；OfferToday / JobsDB 用渠道深链直接进入
 * 只读审核页，Boss / Liepin / 51job / Zhilian 仍打开各自的原配置页。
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
  /** 站内路由路径（不含查询参数），用于选中态比较。 */
  path: string
  /** 只有 /workbench 的渠道深链条目带 channel。 */
  channel?: string
}

/** 审核页路径；侧栏“岗位审核”与渠道深链都以它为目标。 */
export const SIDEBAR_REVIEW_PATH = '/workbench'

/** 四个配置页里唯一的站内审核入口文案。 */
export const PLATFORM_REVIEW_LINK_LABEL = '查看该平台岗位'

/** 只读审核页支持的四个配置平台渠道，canonical 51job token 是 JOB51。 */
export const PLATFORM_REVIEW_CHANNELS = ['BOSS', 'LIEPIN', 'JOB51', 'ZHILIAN'] as const
export type PlatformReviewChannel = (typeof PLATFORM_REVIEW_CHANNELS)[number]

/** OfferToday / JobsDB 深链直达审核页；其余渠道不占用平台入口的选中态。 */
const DEEP_LINK_CHANNELS = new Set(['OFFERTODAY', 'JOBSDB'])

function normalizePath(pathname?: string | null): string {
  const value = (pathname ?? '').trim().split('?')[0].split('#')[0]
  if (!value) return ''
  const trimmed = value.replace(/\/+$/, '')
  return trimmed || '/'
}

/** 51JOB 是后端接受的旧别名；显示与比较统一用 JOB51。 */
function normalizeChannel(channel?: string | null): string {
  const value = (channel ?? '').trim().toUpperCase()
  return value === '51JOB' ? 'JOB51' : value
}

function entry(
  id: SidebarEntryId,
  label: string,
  path: string,
  channel?: string,
): SidebarEntry {
  return {
    id,
    label,
    href: channel ? `${path}?channel=${channel}` : path,
    path,
    ...(channel ? { channel } : {}),
  }
}

/**
 * 纯函数：七个同级入口按固定顺序各出现一次。每次返回新数组与新对象，
 * 调用方修改返回值不会污染下一次展示。
 */
export function sidebarEntries(): SidebarEntry[] {
  return [
    entry('review', '岗位审核', SIDEBAR_REVIEW_PATH),
    entry('boss', 'Boss', '/boss'),
    entry('liepin', 'Liepin', '/liepin'),
    entry('job51', '51job', '/51job'),
    entry('zhilian', 'Zhilian', '/zhilian'),
    entry('offertoday', 'OfferToday', SIDEBAR_REVIEW_PATH, 'OFFERTODAY'),
    entry('jobsdb', 'JobsDB', SIDEBAR_REVIEW_PATH, 'JOBSDB'),
  ]
}

/**
 * 配置页的“查看该平台岗位”链接。只拼站内 URL，不携带授权、任务或执行参数。
 */
export function platformReviewHref(channel: PlatformReviewChannel): string {
  return `${SIDEBAR_REVIEW_PATH}?channel=${channel}`
}

/**
 * 选中态：路径先比；/workbench 上只有 OfferToday / JobsDB 深链把选中态
 * 让给对应平台项，其余渠道（含 BOSS / LIEPIN / JOB51 / ZHILIAN）仍算审核视图。
 */
export function isSidebarEntryActive(
  entryToCheck: SidebarEntry,
  pathname?: string | null,
  channel?: string | null,
): boolean {
  if (normalizePath(pathname) !== entryToCheck.path) return false
  if (entryToCheck.path !== SIDEBAR_REVIEW_PATH) return true
  const normalized = normalizeChannel(channel)
  if (entryToCheck.channel) return normalized === entryToCheck.channel
  return !DEEP_LINK_CHANNELS.has(normalized)
}

/** 当前最多一个入口处于选中态；兼容页（/platforms）等不返回任何入口。 */
export function activeSidebarEntryId(
  pathname?: string | null,
  channel?: string | null,
): SidebarEntryId | null {
  return sidebarEntries().find(item => isSidebarEntryActive(item, pathname, channel))?.id ?? null
}
