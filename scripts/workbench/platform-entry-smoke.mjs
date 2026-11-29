// #59 六平台导航：Playwright 从静态导出和合成 API 加载页面，无需启动服务。
//
// 先构建：cd front && ./node_modules/.bin/next build
// 运行：
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.js node scripts/workbench/platform-entry-smoke.mjs
//
// 合成数据只存在本测试进程内；页面本身不包含样例卡。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed playwright module')
const { default: { chromium } } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href)

const frontRoot = resolve('front')
const outDir = join(frontRoot, 'out')
for (const page of ['workbench', 'boss', 'liepin', '51job', 'zhilian', 'offertoday', 'jobsdb', 'platforms',
  'boss/analysis', '51job/analysis', 'zhilian/analysis'].map(path => `${path}.html`))
  await readFile(join(outDir, page)).catch(() => {
    throw new Error(`missing static export ${join(outDir, page)}; run: cd front && ./node_modules/.bin/next build`)
  })

const JD = 'Build and evaluate AI search applications with Python and synthetic data.\n'
  + 'Communicate clearly in written English with reproducible evaluation notes and tests.'

const SIDEBAR_IDS = ['review', 'boss', 'liepin', 'job51', 'zhilian', 'offertoday', 'jobsdb']
const SIDEBAR_LABELS = ['岗位审核', 'Boss', 'Liepin', '51job', 'Zhilian', 'OfferToday', 'JobsDB']
const SIDEBAR_HREFS = [
  '/workbench',
  '/boss',
  '/liepin',
  '/51job',
  '/zhilian',
  '/offertoday',
  '/jobsdb',
]

function canonical(channel) {
  const value = (channel || '').trim().toUpperCase()
  return value === '51JOB' ? 'JOB51' : value
}

function card(overrides) {
  return {
    channel: 'OFFERTODAY', company: 'Synthetic Co', title: '合成岗位',
    url: 'https://example.test/job/synthetic', region: 'HK', language: 'en',
    lastSeenAt: '2026-11-29T02:00:00Z', stale: false,
    description: JD, descriptionComplete: true,
    status: 'ANALYSIS_READY', statusLabel: '已分析', verdict: 'UNDETERMINED', verdictLabel: '待定',
    reason: '', nextAction: '暂无建议', requirements: [],
    preparation: { status: 'NOT_PREPARED', label: '未准备' },
    ...overrides,
  }
}

/** 后端 GET /api/workbench/review-cards 的合成响应；顺序即后端查询顺序。 */
const cardsAll = [
  card({
    candidateId: 'c-offer', channel: 'OFFERTODAY', company: 'Synthetic Offer', title: 'AI 应用工程师',
    url: 'https://www.offertoday.com/hk/job/synthetic-offer', region: 'HK', language: 'en',
    status: 'ANALYSIS_READY', statusLabel: '已分析', verdict: 'MATCH', verdictLabel: '建议投',
  }),
  card({
    candidateId: 'c-jobsdb', channel: 'JOBSDB', company: 'Synthetic JobsDB', title: '数据工程师',
    url: 'https://hk.jobsdb.com/job/synthetic-expired', region: 'HK', language: 'en',
    status: 'INELIGIBLE', statusLabel: '不适用', reason: '不适用（范围已到期）',
  }),
  card({
    candidateId: 'c-boss', channel: 'BOSS', company: 'Synthetic Boss', title: '算法工程师',
    url: 'https://www.zhipin.com/job_detail/synthetic-boss.html', region: 'MAINLAND', language: 'zh',
  }),
]

const platformMounts = [
  { path: '/boss', channel: 'BOSS', entry: 'boss', heading: 'Boss直聘配置', cardId: 'c-boss', analysis: 'Boss 投递分析' },
  { path: '/liepin', channel: 'LIEPIN', entry: 'liepin', heading: '猎聘配置', login: '猎聘' },
  { path: '/51job', channel: 'JOB51', entry: 'job51', heading: '51job配置', login: '51job', analysis: '51job 投递分析' },
  { path: '/zhilian', channel: 'ZHILIAN', entry: 'zhilian', heading: '智联招聘配置', login: '智联招聘', analysis: '智联 投递分析' },
  { path: '/offertoday', channel: 'OFFERTODAY', entry: 'offertoday', heading: 'OfferToday', cardId: 'c-offer' },
  { path: '/jobsdb', channel: 'JOBSDB', entry: 'jobsdb', heading: 'JobsDB', cardId: 'c-jobsdb' },
]

/** 配置页挂载时的本地只读引导请求；返回合成响应，避免页面停在加载态。 */
const BOOTSTRAP_READS = new Map([
  ['/api/boss/config', '{}'],
  ['/api/boss/config/resume-image', '{"exists":false}'],
  ['/api/liepin/config', '{}'],
  ['/api/51job/config', '{}'],
  ['/api/zhilian/config', '{}'],
  ['/api/workbench/jobsdb/login', '{"loginStatus":"IDLE","cliConfigured":false}'],
  ['/api/jobs/login-status/stream', 'event: connected\ndata: {}\n\n'],
])
for (const { path } of platformMounts.filter(item => item.analysis)) {
  BOOTSTRAP_READS.set(`/api${path}/list`, '{"items":[],"total":0}')
  // 验证旧分析路由与选中态，使用无统计数据的场景。
  BOOTSTRAP_READS.set(`/api${path}/stats`, 'null')
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp',
}

const base = 'http://127.0.0.1'
const screenshots = await mkdtemp(join(tmpdir(), 'platform-entry-smoke-'))

let browser
const networkLog = []

function records() {
  return { all: [], external: [], writes: [], unexpected: [], reviewCards: [], state: [], bootstrap: [] }
}

async function openPage() {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: process.env.PLAYWRIGHT_SINGLE_PROCESS === 'true' ? ['--single-process', '--in-process-gpu'] : [],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' })
  const log = records()
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    log.all.push(`${request.method()} ${url.pathname}${url.search}`)
    const readOnly = ['GET', 'HEAD'].includes(request.method())
    if (!readOnly) log.writes.push(`${request.method()} ${url.pathname}`)
    if (url.origin !== base) {
      log.external.push(url.href)
      return route.abort('blockedbyclient')
    }
    if (!readOnly) return route.abort('blockedbyclient')
    if (url.pathname === '/api/health' || url.pathname === '/actuator/health')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'UP' }) })
    if (url.pathname === '/api/workbench/review-cards') {
      log.reviewCards.push(url.search)
      const requested = canonical(url.searchParams.get('channel'))
      const cards = requested ? cardsAll.filter(item => item.channel === requested) : cardsAll
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cards }) })
    }
    if (url.pathname === '/api/workbench/state') {
      log.state.push(url.pathname + url.search)
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '平台导航测试：API 未连接' }) })
    }
    if (BOOTSTRAP_READS.has(url.pathname)) {
      log.bootstrap.push(`${request.method()} ${url.pathname}`)
      const streaming = url.pathname === '/api/jobs/login-status/stream'
      return route.fulfill({
        status: 200,
        contentType: streaming ? 'text/event-stream' : 'application/json',
        body: BOOTSTRAP_READS.get(url.pathname),
      })
    }
    if (url.pathname.startsWith('/api/')) {
      log.unexpected.push(`${request.method()} ${url.pathname}`)
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `合成测试未提供 ${url.pathname}` }) })
    }
    const path = url.pathname.replace(/\/+$/, '') || '/index.html'
    const file = resolve(outDir, `.${extname(path) ? path : `${path}.html`}`)
    const body = file.startsWith(`${outDir}/`) ? await readFile(file).catch(() => null) : null
    return body ? route.fulfill({ body, contentType: mime[extname(file)] }) : route.fulfill({ status: 404 })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  return { page, log, errors }
}

async function sidebarState(page) {
  return page.locator('nav [data-sidebar-entry]').evaluateAll(nodes => nodes.map(node => ({
    id: node.getAttribute('data-sidebar-entry'),
    href: node.getAttribute('href'),
    label: (node.textContent || '').trim(),
    active: node.getAttribute('aria-current') === 'page',
  })))
}

async function waitSidebar(page) {
  await page.locator('nav [data-sidebar-entry="review"]').waitFor()
}

/** 七个同级入口各一次、没有平台导航入口，且只有 expectedActive 选中。 */
async function assertSidebar(page, expectedActive) {
  const entries = await sidebarState(page)
  assert.deepEqual(entries.map(entry => entry.id), SIDEBAR_IDS, '侧栏入口 id 顺序')
  assert.deepEqual(entries.map(entry => entry.href), SIDEBAR_HREFS, '侧栏入口 href')
  assert.deepEqual(entries.map(entry => entry.label), SIDEBAR_LABELS, '侧栏入口文案各一次')
  assert.deepEqual(entries.filter(entry => entry.active).map(entry => entry.id), expectedActive, '侧栏选中项')
  const text = await page.locator('nav').innerText()
  assert.equal(text.includes('平台导航'), false, '侧栏不得再有平台导航入口')
  assert.equal(await page.locator('nav a[href="/platforms"]').count(), 0, '侧栏不得链接 /platforms')
}

async function cardIds(page) {
  return page.locator('[data-review-card]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-review-card')))
}

async function waitForCards(page, count) {
  await page.waitForFunction(expected => document.querySelectorAll('[data-review-card]').length === expected, count)
}

function assertLocalReadOnly(log, label, { allowState = false } = {}) {
  assert.deepEqual(log.external, [], `${label}: 外部请求必须为零`)
  assert.deepEqual(log.writes, [], `${label}: 写请求必须为零`)
  assert.deepEqual(log.unexpected, [], `${label}: 不得请求未预期的接口（含 Worker / task / claim / 投递）`)
  for (const entry of log.all) {
    const method = entry.slice(0, entry.indexOf(' '))
    assert.equal(method === 'GET' || method === 'HEAD', true, `${label}: 只允许本地只读请求：${entry}`)
  }
  for (const search of log.reviewCards)
    assert.equal(search === '' || /^\?channel=[A-Z0-9]+$/.test(search), true, `${label}: review-cards 只带渠道过滤`)
  if (!allowState) assert.equal(log.state.length, 0, `${label}: 审核页不得请求 /state`)
}

function recordNetwork(label, log) {
  networkLog.push({
    label,
    total: log.all.length,
    reviewCards: log.reviewCards,
    state: log.state,
    bootstrap: log.bootstrap,
    writes: log.writes,
    external: log.external,
    unexpected: log.unexpected,
  })
}

async function expectUrl(page, predicate, label) {
  await page.waitForURL(url => predicate(new URL(url)), { timeout: 15000 })
  assert.equal(predicate(new URL(page.url())), true, label)
}

const isChannel = (channel) => url => url.pathname === '/workbench' && url.searchParams.get('channel') === channel
const isReviewAll = url => url.pathname === '/workbench' && !url.searchParams.has('channel')

try {
  for (const mount of platformMounts) {
    const { page, log, errors } = await openPage()
    await page.goto(base + '/workbench')
    await waitForCards(page, cardsAll.length)
    await assertSidebar(page, ['review'])

    await page.locator(`[data-sidebar-entry="${mount.entry}"]`).click()
    await expectUrl(page, url => url.pathname === mount.path && !url.search, mount.path)
    await page.getByRole('heading', { level: 1, name: mount.heading, exact: true }).waitFor()
    await assertSidebar(page, [mount.entry])

    const tabs = page.getByRole('tab')
    assert.deepEqual(await tabs.allTextContents(), mount.login
      ? ['平台配置', '投递分析']
      : ['平台配置', '投递分析', '岗位审核', '执行审计'])
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true')
    if (mount.login) {
      const login = page.getByRole('button', { name: `打开 ${mount.login} 登录浏览器`, exact: true })
      await login.waitFor()
      assert.equal(await login.isEnabled(), true)
    } else {
      const priorReads = log.reviewCards.length
      await page.getByRole('tab', { name: '岗位审核', exact: true }).click()
      await waitForCards(page, 1)
      assert.deepEqual(await cardIds(page), [mount.cardId])
      assert.equal(await page.locator('#review-channel').count(), 0)
      await assertSidebar(page, [mount.entry])

      // 浏览详情与筛选只使用本地卡片，显式刷新只重读同一渠道。
      await page.locator(`[data-review-card="${mount.cardId}"]`).click()
      await page.locator(`[data-review-detail="${mount.cardId}"]`).waitFor()
      await page.locator('[data-review-filter="STRENGTHEN"]').click()
      await page.getByRole('region', { name: '岗位审核筛选空态' }).waitFor()
      await page.locator('[data-review-filter="ALL"]').click()
      await waitForCards(page, 1)
      assert.deepEqual(log.reviewCards.slice(priorReads), [`?channel=${mount.channel}`])
      const refresh = page.waitForResponse(`${base}/api/workbench/review-cards?channel=${mount.channel}`)
      await page.getByRole('button', { name: '刷新岗位卡', exact: true }).click()
      assert.equal((await refresh).status(), 200)
      await waitForCards(page, 1)
      assert.deepEqual(log.reviewCards.slice(priorReads), Array(2).fill(`?channel=${mount.channel}`))
    }

    if (mount.login || mount.entry === 'boss') {
      await page.getByRole('tab', { name: '平台配置', exact: true }).click()
      const reviewLink = page.getByRole('link', { name: '查看该平台岗位', exact: true })
      assert.equal(await reviewLink.count(), 1)
      assert.equal(await reviewLink.getAttribute('href'), `/workbench?channel=${mount.channel}`)
      await reviewLink.click()
    } else {
      await page.goto(base + `/workbench?channel=${mount.channel}`)
    }
    await expectUrl(page, isChannel(mount.channel), `旧 ${mount.channel} 审核深链`)
    await waitSidebar(page)
    await assertSidebar(page, ['review'])
    if (mount.cardId) {
      await waitForCards(page, 1)
      assert.deepEqual(await cardIds(page), [mount.cardId])
    } else {
      await page.getByRole('heading', { name: '该渠道暂无候选岗位', exact: true }).waitFor()
      assert.deepEqual(await cardIds(page), [])
      assert.equal(await page.locator('[data-review-detail]').count(), 0)
    }
    assert.equal(await page.locator('#review-channel').inputValue(), mount.channel)
    assert.equal(log.reviewCards.at(-1), `?channel=${mount.channel}`)

    if (mount.entry === 'offertoday' || mount.entry === 'jobsdb') {
      await page.reload()
      await waitForCards(page, 1)
      await assertSidebar(page, ['review'])
      assert.deepEqual(await cardIds(page), [mount.cardId])
      assert.equal(await page.locator('#review-channel').inputValue(), mount.channel)
    }

    await page.locator('[data-sidebar-entry="review"]').click()
    await expectUrl(page, isReviewAll, '侧栏岗位审核返回全部渠道')
    await waitForCards(page, cardsAll.length)
    await assertSidebar(page, ['review'])
    assert.equal(await page.locator('#review-channel').inputValue(), '')
    assert.deepEqual(await cardIds(page), cardsAll.map(item => item.candidateId))

    if (mount.entry === 'offertoday') {
      await page.locator('#review-channel').selectOption('OFFERTODAY')
      await expectUrl(page, isChannel('OFFERTODAY'), '页内切换渠道后网址应更新')
      await waitForCards(page, 1)
      assert.deepEqual(await cardIds(page), ['c-offer'])
      await assertSidebar(page, ['review'])
    }

    if (mount.analysis) {
      const response = await page.goto(base + mount.path + '/analysis')
      assert.equal(response.status(), 200)
      await page.getByRole('heading', { name: mount.analysis, exact: true }).waitFor()
      await waitSidebar(page)
      await assertSidebar(page, [mount.entry])
    }

    await browser.close()
    assertLocalReadOnly(log, `${mount.path} 与旧深链`)
    assert.deepEqual(errors, [])
    recordNetwork(mount.entry, log)
  }

  // 3) 旧书签 /platforms：状态接口 503 时静态表与“未连接”仍可见，侧栏不再链接它。
  {
    const { page, log, errors } = await openPage()
    await page.goto(`${base}/platforms`)
    const table = page.locator('table[data-testid="platform-navigation"]')
    await table.waitFor()
    const alert = page.locator("p[role='alert']").first()
    await alert.waitFor()
    assert.match(await alert.innerText(), /运行时状态未连接/)
    const names = (await table.locator('tbody tr th[scope=row] > span:first-child').allTextContents()).map(name => name.trim())
    assert.deepEqual(names, ['Boss', 'Liepin', '51job', 'Zhilian', 'OfferToday', 'JobsDB', '公司官网'])
    assert.equal(await table.locator('tbody tr').count(), 7)
    assert.equal(await table.locator('tr[data-platform-row=boss] a[href="/boss"]').count(), 1)
    assert.equal(await table.locator('tr[data-platform-row=boss] a[href="/workbench"]').count(), 1)

    await waitSidebar(page)
    await assertSidebar(page, [])
    for (const { path, entry } of platformMounts)
      assert.equal(await table.locator(`tr[data-platform-row="${entry}"] a[href="${path}"]`).count(), 1)
    assert.deepEqual(log.state, ['/api/workbench/state?refreshMatching=false'])
    await page.screenshot({ path: join(screenshots, 'platforms-503.png'), fullPage: true })
    await browser.close()
    assertLocalReadOnly(log, '/platforms 状态不可用', { allowState: true })
    assert.deepEqual(errors, [])
    recordNetwork('platforms-legacy-503', log)
  }

  const networkPath = join(screenshots, 'platform-entry-network.json')
  await writeFile(networkPath, JSON.stringify(networkLog, null, 2))
  console.log(JSON.stringify({
    network: networkPath,
    screenshot: join(screenshots, 'platforms-503.png'),
    checks: '六平台侧栏、选中态、两段及四段页面、旧审核和分析深链、/platforms 503、零外部请求及写请求、审核零 /state',
  }, null, 2))
} finally {
  if (browser) await browser.close()
}
