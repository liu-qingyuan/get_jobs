/**
 * 侧栏导航 UI read model 的纯数据测试。
 *
 * 运行（Node 25 直接剥离类型，无需新增依赖）：
 *   cd front && node --no-warnings test/sidebar-navigation.test.mjs
 *
 * 这里只断言入口、链接与选中态；页面落地、网络记录由
 * scripts/workbench/platform-entry-smoke.mjs 证明。
 */
import assert from 'node:assert/strict'
import {
  PLATFORM_REVIEW_CHANNELS,
  PLATFORM_REVIEW_LINK_LABEL,
  activeSidebarEntryId,
  isSidebarEntryActive,
  platformReviewHref,
  sidebarEntries,
} from '../lib/sidebar-navigation.ts'

const passed = []
function check(name, fn) {
  fn()
  passed.push(name)
}
check('岗位审核与六个平台各一次、同级，顺序固定', () => {
  const entries = sidebarEntries()
  assert.equal(entries.length, 7)
  assert.deepEqual(entries.map(item => item.label), ['岗位审核', 'Boss', 'Liepin', '51job', 'Zhilian', 'OfferToday', 'JobsDB'])
  for (const label of ['岗位审核', 'Boss', 'Liepin', '51job', 'Zhilian', 'OfferToday', 'JobsDB'])
    assert.equal(entries.filter(item => item.label === label).length, 1, `${label} 只能出现一次`)
  assert.equal(new Set(entries.map(item => item.id)).size, 7)
  assert.equal(new Set(entries.map(item => item.href)).size, 7, '七个入口必须各有独立目标')
})

check('侧栏不再有平台导航、手工任务、claim 或账本入口', () => {
  const entries = sidebarEntries()
  const copy = entries.map(item => `${item.label} ${item.href}`).join('\n')
  for (const banned of ['平台导航', '/platforms', '手工任务', 'claim', '账本'])
    assert.equal(copy.includes(banned), false, `侧栏不得包含：${banned}`)
})

check('全局审核与六个独立平台页各有对应入口', () => {
  const entries = sidebarEntries()
  assert.deepEqual(
    Object.fromEntries(entries.map(item => [item.id, item.href])),
    {
      review: '/workbench',
      boss: '/boss',
      liepin: '/liepin',
      job51: '/51job',
      zhilian: '/zhilian',
      offertoday: '/offertoday',
      jobsdb: '/jobsdb',
    },
  )
  for (const item of entries) assert.equal(item.href.startsWith('/'), true, `${item.id} 必须是站内入口`)
})

check('全局审核和六个平台页各自选中，兼容页无选中项', () => {
  for (const { id, href } of sidebarEntries()) {
    assert.equal(activeSidebarEntryId(href), id)
    assert.deepEqual(sidebarEntries().filter(item => isSidebarEntryActive(item, href)).map(item => item.id), [id])
  }
  assert.equal(activeSidebarEntryId('/platforms'), null)
})

check('旧渠道审核深链统一选中岗位审核', () => {
  for (const channel of ['BOSS', 'LIEPIN', 'JOB51', '51JOB', 'ZHILIAN', 'OFFERTODAY', 'JOBSDB', 'OFFICIAL']) {
    const href = `/workbench?channel=${channel}`
    assert.equal(activeSidebarEntryId(href), 'review')
    assert.deepEqual(sidebarEntries().filter(item => isSidebarEntryActive(item, href)).map(item => item.id), ['review'])
  }
})

check('旧分析子页选中所属平台，按完整路径段匹配', () => {
  assert.equal(activeSidebarEntryId('/boss/analysis/'), 'boss')
  assert.equal(activeSidebarEntryId('/51job/analysis'), 'job51')
  assert.equal(activeSidebarEntryId('/zhilian/analysis'), 'zhilian')
  assert.equal(activeSidebarEntryId('/workbench/?channel=OFFERTODAY'), 'review')
  assert.equal(activeSidebarEntryId('/boss-other'), null)
})

check('四个配置页的“查看该平台岗位”链接指向对应渠道审核页', () => {
  assert.deepEqual([...PLATFORM_REVIEW_CHANNELS], ['BOSS', 'LIEPIN', 'JOB51', 'ZHILIAN'])
  assert.equal(PLATFORM_REVIEW_LINK_LABEL, '查看该平台岗位')
  assert.deepEqual(
    PLATFORM_REVIEW_CHANNELS.map(channel => platformReviewHref(channel)),
    ['/workbench?channel=BOSS', '/workbench?channel=LIEPIN', '/workbench?channel=JOB51', '/workbench?channel=ZHILIAN'],
  )
})

check('纯函数：每次返回副本，外部修改不污染下一次展示', () => {
  const first = sidebarEntries()
  const second = sidebarEntries()
  assert.deepEqual(first, second)
  first[0].label = 'tampered'
  first[0].href = '/tampered'
  first.pop()
  const third = sidebarEntries()
  assert.equal(third.length, 7)
  assert.equal(third[0].label, '岗位审核')
  assert.equal(third[0].href, '/workbench')
})

check('只暴露展示字段，没有授权/执行/写入口', () => {
  for (const item of sidebarEntries()) {
    assert.deepEqual(Object.keys(item).sort(), ['href', 'id', 'label'])
    for (const key of ['authorize', 'execute', 'dispatch', 'claim', 'send', 'run', 'start'])
      assert.equal(key in item, false, `${item.id} 不得暴露 ${key}`)
  }
})

console.log(`sidebar-navigation: ${passed.length} tests passed`)
for (const name of passed) console.log(`  ✓ ${name}`)
