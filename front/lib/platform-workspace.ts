export const PLATFORM_SECTION_LABELS = {
  config: '平台配置',
  analysis: '投递分析',
  review: '岗位审核',
  audit: '执行审计',
} as const

type PlatformSection = keyof typeof PLATFORM_SECTION_LABELS

export const DEFAULT_PLATFORM_SECTION = 'config'

export interface PlatformDescriptor {
  readonly href: string
  readonly channel: 'BOSS' | 'OFFERTODAY' | 'JOBSDB'
  readonly sections: readonly [typeof DEFAULT_PLATFORM_SECTION, ...PlatformSection[]]
}

export const BOSS_WORKSPACE = {
  href: '/boss',
  channel: 'BOSS',
  sections: ['config', 'analysis', 'review', 'audit'],
} as const satisfies PlatformDescriptor

export const OFFERTODAY_WORKSPACE = {
  href: '/offertoday',
  channel: 'OFFERTODAY',
  sections: ['config', 'analysis', 'review', 'audit'],
} as const satisfies PlatformDescriptor

export const JOBSDB_WORKSPACE = {
  href: '/jobsdb',
  channel: 'JOBSDB',
  sections: ['config', 'analysis', 'review', 'audit'],
} as const satisfies PlatformDescriptor
