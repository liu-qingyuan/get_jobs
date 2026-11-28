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
function entryById(entries, id) {
  const found = entries.filter(item => item.id === id)
  assert.equal(found.length, 1, `${id} 必须且只能出现一次`)
  return found[0]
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

check('每个入口 href 正确，OfferToday/JobsDB 走渠道深链', () => {
  const entries = sidebarEntries()
  assert.deepEqual(
    Object.fromEntries(entries.map(item => [item.id, item.href])),
    {
      review: '/workbench',
      boss: '/boss',
      liepin: '/liepin',
      job51: '/51job',
      zhilian: '/zhilian',
      offertoday: '/workbench?channel=OFFERTODAY',
      jobsdb: '/workbench?channel=JOBSDB',
    },
  )
  for (const item of entries) assert.equal(item.href.startsWith('/'), true, `${item.id} 必须是站内入口`)
})

check('未带 channel 的 /workbench 选中岗位审核，四个配置页各自选中', () => {
  const entries = sidebarEntries()
  for (const channel of [undefined, null, '', 'OFFICIAL'])
    assert.equal(activeSidebarEntryId('/workbench', channel), 'review', `channel=${channel} 应选中岗位审核`)
  assert.equal(activeSidebarEntryId('/boss', ''), 'boss')
  assert.equal(activeSidebarEntryId('/liepin', ''), 'liepin')
  assert.equal(activeSidebarEntryId('/51job', ''), 'job51')
  assert.equal(activeSidebarEntryId('/zhilian', ''), 'zhilian')
  assert.equal(activeSidebarEntryId('/platforms', ''), null, '兼容页不应高亮任何侧栏项')
  for (const item of entries) assert.equal(typeof isSidebarEntryActive(item, '/workbench', ''), 'boolean')
})

check('OfferToday/JobsDB 深链只选中对应平台项，岗位审核不再选中', () => {
  for (const channel of ['OFFERTODAY', 'offertoday', ' offertoday ']) {
    assert.equal(activeSidebarEntryId('/workbench', channel), 'offertoday')
    assert.equal(isSidebarEntryActive(entryById(sidebarEntries(), 'review'), '/workbench', channel), false)
    assert.equal(isSidebarEntryActive(entryById(sidebarEntries(), 'jobsdb'), '/workbench', channel), false)
  }
  for (const channel of ['JOBSDB', 'jobsdb']) {
    assert.equal(activeSidebarEntryId('/workbench', channel), 'jobsdb')
    assert.equal(isSidebarEntryActive(entryById(sidebarEntries(), 'review'), '/workbench', channel), false)
    assert.equal(isSidebarEntryActive(entryById(sidebarEntries(), 'offertoday'), '/workbench', channel), false)
  }
})

check('BOSS/LIEPIN/JOB51/ZHILIAN 审核深链选中岗位审核，不高亮配置页入口', () => {
  for (const channel of ['BOSS', 'LIEPIN', 'JOB51', '51JOB', 'ZHILIAN']) {
    assert.equal(activeSidebarEntryId('/workbench', channel), 'review', `channel=${channel} 应选中岗位审核`)
    for (const id of ['boss', 'liepin', 'job51', 'zhilian'])
      assert.equal(isSidebarEntryActive(entryById(sidebarEntries(), id), '/workbench', channel), false, `${id} 不得在 /workbench 高亮`)
  }
})

check('尾斜杠与绝对路径不影响选中态', () => {
  assert.equal(activeSidebarEntryId('/workbench/', ''), 'review')
  assert.equal(activeSidebarEntryId('/boss/', ''), 'boss')
  assert.equal(activeSidebarEntryId('/workbench/?channel=OFFERTODAY', 'OFFERTODAY'), 'offertoday')
  assert.equal(activeSidebarEntryId('/workbench?channel=JOBSDB', 'JOBSDB'), 'jobsdb')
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
    assert.deepEqual(Object.keys(item).sort(), ['channel', 'href', 'id', 'label', 'path'].filter(key => key in item).sort())
    for (const key of ['authorize', 'execute', 'dispatch', 'claim', 'send', 'run', 'start'])
      assert.equal(key in item, false, `${item.id} 不得暴露 ${key}`)
  }
})

console.log(`sidebar-navigation: ${passed.length} tests passed`)
for (const name of passed) console.log(`  ✓ ${name}`)
