// #50 侧栏直达六个平台：静态导出 + Playwright，只拦截 /api/**，不连接真实后端或平台。
//
// 先构建：cd front && ./node_modules/.bin/next build
// 运行：
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.js node scripts/workbench/platform-entry-smoke.mjs
//
// 合成数据只存在本测试进程内；页面本身不包含样例卡。
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

assert(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed playwright module')
const { default: { chromium } } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href)

const frontRoot = resolve('front')
const outDir = join(frontRoot, 'out')
for (const page of ['workbench.html', 'boss.html', 'liepin.html', '51job.html', 'zhilian.html', 'platforms.html'])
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
  '/workbench?channel=OFFERTODAY',
  '/workbench?channel=JOBSDB',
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

const CHANNEL_LABELS = {
  OFFERTODAY: 'OfferToday HK', JOBSDB: 'JobsDB', BOSS: 'Boss',
  LIEPIN: 'Liepin', JOB51: '51job', ZHILIAN: 'Zhilian',
}

/** 四个旧配置页：路径、目标渠道、侧栏入口、页面文案、该渠道是否有合成候选。 */
const platformMounts = [
  { path: '/boss', channel: 'BOSS', entry: 'boss', pageText: 'Boss直聘配置', hasCards: true },
  { path: '/liepin', channel: 'LIEPIN', entry: 'liepin', pageText: '猎聘配置', hasCards: false },
  { path: '/51job', channel: 'JOB51', entry: 'job51', pageText: '51job配置', hasCards: false },
  { path: '/zhilian', channel: 'ZHILIAN', entry: 'zhilian', pageText: '智联招聘配置', hasCards: false },
]

/** 配置页挂载时的本地只读引导请求；返回合成响应，避免页面停在加载态。 */
const BOOTSTRAP_READS = new Map([
  ['/api/boss/config', '{}'],
  ['/api/boss/config/resume-image', '{"exists":false}'],
  ['/api/liepin/config', '{}'],
  ['/api/51job/config', '{}'],
  ['/api/zhilian/config', '{}'],
  ['/api/jobs/login-status/stream', 'event: connected\ndata: {}\n\n'],
])

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp',
}

const staticServer = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname)
  const clean = pathname.replace(/\/+$/, '') || '/index.html'
  const candidates = clean === '/' ? [join(outDir, 'index.html')] : [
    join(outDir, clean), join(outDir, `${clean}.html`), join(outDir, clean, 'index.html'),
  ]
  for (const file of candidates) {
    try {
      const body = await readFile(file)
      response.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' })
      response.end(body)
      return
    } catch { /* try next mapping */ }
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  response.end('not found')
})
staticServer.listen(0, '127.0.0.1')
await once(staticServer, 'listening')
const base = `http://127.0.0.1:${staticServer.address().port}`
const screenshots = await mkdtemp(join(tmpdir(), 'platform-entry-smoke-'))

let browser
const networkLog = []

function records() {
  return { all: [], external: [], writes: [], unexpected: [], reviewCards: [], state: [], bootstrap: [] }
}

async function openPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' })
  const log = records()
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    log.all.push(`${request.method()} ${url.pathname}${url.search}`)
    if (url.origin !== base) {
      log.external.push(url.href)
      return route.abort('blockedbyclient')
    }
    if (url.pathname === '/api/health' || url.pathname === '/actuator/health')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'UP' }) })
    if (url.pathname === '/api/workbench/review-cards') {
      log.reviewCards.push(url.search)
      if (request.method() !== 'GET') {
        log.writes.push(`${request.method()} ${url.pathname}`)
        return route.fulfill({ status: 405, contentType: 'application/json', body: JSON.stringify({ error: '合成测试只允许只读' }) })
      }
      const requested = canonical(url.searchParams.get('channel'))
      const cards = requested ? cardsAll.filter(item => item.channel === requested) : cardsAll
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cards }) })
    }
    if (url.pathname === '/api/workbench/state') {
      log.state.push(url.pathname)
      // 与 PlatformNavigationDomTest 相同：本地状态接口 503，模拟未连接。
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
      if (request.method() !== 'GET') log.writes.push(`${request.method()} ${url.pathname}`)
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: `合成测试未提供 ${url.pathname}` }) })
    }
    return route.continue()
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  return { context, page, log, errors }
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

async function settle(page) {
  await delay(1600) // 等侧栏 7 项错峰动画（最迟约 1.1s）、PageHeader / 卡片动画稳定后再截图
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
  browser = await chromium.launch({ channel: 'chrome', headless: true })

  // 1) /workbench：点侧栏 OfferToday / JobsDB 深链，再点“岗位审核”回到全部。
  {
    const { context, page, log, errors } = await openPage()
    await page.goto(`${base}/workbench`)
    await waitForCards(page, cardsAll.length)
    await waitSidebar(page)
    await settle(page)
    await assertSidebar(page, ['review'])
    assert.equal(await page.locator('#review-channel').inputValue(), '')
    assert.deepEqual(await cardIds(page), cardsAll.map(item => item.candidateId), '默认审核显示全部渠道')
    await page.screenshot({ path: join(screenshots, 'workbench-review-all.png'), fullPage: true })

    // OfferToday 深链
    await page.locator('[data-sidebar-entry="offertoday"]').click()
    await expectUrl(page, isChannel('OFFERTODAY'), '点 OfferToday 后网址应带渠道')
    await waitForCards(page, 1)
    await waitSidebar(page)
    assert.deepEqual(await cardIds(page), ['c-offer'])
    assert.equal(await page.locator('#review-channel').inputValue(), 'OFFERTODAY')
    await assertSidebar(page, ['offertoday'])
    const offerText = await page.locator('[data-review-card="c-offer"]').innerText()
    assert.equal(offerText.includes('OfferToday HK'), true, '卡片渠道必须是 OfferToday')
    assert.equal((await page.locator('[data-review-detail]').innerText()).includes('OfferToday HK'), true)
    await settle(page)
    await page.screenshot({ path: join(screenshots, 'workbench-channel-offertoday.png'), fullPage: true })

    // 刷新后网址、选中项与卡片渠道保持一致
    await page.reload()
    await waitForCards(page, 1)
    await waitSidebar(page)
    assert.equal(new URL(page.url()).searchParams.get('channel'), 'OFFERTODAY')
    await assertSidebar(page, ['offertoday'])
    assert.deepEqual(await cardIds(page), ['c-offer'])

    // JobsDB 深链
    await page.locator('[data-sidebar-entry="jobsdb"]').click()
    await expectUrl(page, isChannel('JOBSDB'), '点 JobsDB 后网址应带渠道')
    await waitForCards(page, 1)
    await waitSidebar(page)
    assert.deepEqual(await cardIds(page), ['c-jobsdb'])
    assert.equal(await page.locator('#review-channel').inputValue(), 'JOBSDB')
    await assertSidebar(page, ['jobsdb'])
    const jobsdbText = await page.locator('[data-review-card="c-jobsdb"]').innerText()
    assert.equal(jobsdbText.includes('JobsDB'), true, '卡片渠道必须是 JobsDB')
    await settle(page)
    await page.screenshot({ path: join(screenshots, 'workbench-channel-jobsdb.png'), fullPage: true })

    // 返回岗位审核（全部渠道）
    await page.locator('[data-sidebar-entry="review"]').click()
    await expectUrl(page, isReviewAll, '点岗位审核应回到无渠道的审核页')
    await waitForCards(page, cardsAll.length)
    await waitSidebar(page)
    await assertSidebar(page, ['review'])
    assert.equal(await page.locator('#review-channel').inputValue(), '')
    assert.deepEqual(await cardIds(page), cardsAll.map(item => item.candidateId))
    await settle(page)
    await page.screenshot({ path: join(screenshots, 'workbench-review-back.png'), fullPage: true })

    // 页内渠道下拉同样要同步网址与侧栏选中态（history.replaceState 与 useSearchParams 对齐）。
    await page.locator('#review-channel').selectOption('OFFERTODAY')
    await expectUrl(page, isChannel('OFFERTODAY'), '页内切换渠道后网址应更新')
    await waitForCards(page, 1)
    await waitSidebar(page)
    await assertSidebar(page, ['offertoday'])
    await page.locator('[data-sidebar-entry="review"]').click()
    await expectUrl(page, isReviewAll, '页内切换后再点岗位审核应回到全部渠道')
    await waitForCards(page, cardsAll.length)
    await waitSidebar(page)
    await assertSidebar(page, ['review'])

    assertLocalReadOnly(log, '侧栏渠道深链')
    assert.equal(log.state.length, 0, '审核期间 /state 必须为零')
    for (const search of log.reviewCards)
      assert.equal(search === '' || /^\?channel=(OFFERTODAY|JOBSDB)$/.test(search), true, `审核只按渠道读取：${search}`)
    assert.deepEqual(errors, [])
    recordNetwork('sidebar-review-deep-links', log)
    await context.close()
  }

  // 2) 四个配置页：各自只有一个“查看该平台岗位”，落地页显示当前渠道与空态。
  for (const mount of platformMounts) {
    const { context, page, log, errors } = await openPage()
    await page.goto(base + mount.path)
    await page.getByRole('heading', { level: 1, name: mount.pageText, exact: true }).waitFor()
    await waitSidebar(page)
    await assertSidebar(page, [mount.entry])

    const reviewLink = page.getByRole('link', { name: '查看该平台岗位', exact: true })
    assert.equal(await reviewLink.count(), 1, `${mount.path} 只能有一个“查看该平台岗位”链接`)
    assert.equal(await reviewLink.getAttribute('href'), `/workbench?channel=${mount.channel}`)
    await settle(page)
    await page.screenshot({ path: join(screenshots, `platform-${mount.entry}.png`), fullPage: true })

    await reviewLink.click()
    await expectUrl(page, isChannel(mount.channel), `${mount.path} 应落到对应渠道审核页`)
    await waitSidebar(page)
    await assertSidebar(page, ['review'])
    assert.equal(await page.locator('#review-channel').inputValue(), mount.channel)

    if (mount.hasCards) {
      await waitForCards(page, 1)
      assert.deepEqual(await cardIds(page), ['c-boss'], `${mount.path} 只显示当前渠道候选`)
      const text = await page.locator('[data-review-detail]').innerText()
      assert.equal(text.includes('Boss'), true, '详情必须显示当前平台渠道')
      assert.equal(text.includes('Synthetic Offer'), false, '不得混入其他平台岗位')
    } else {
      // 该渠道无候选：仍显示当前平台渠道和空态，不混入其他平台卡。
      await page.getByText('该渠道暂无候选岗位', { exact: false }).first().waitFor()
      assert.equal(await page.locator('[data-review-card]').count(), 0, '空态不得显示其他平台候选')
      assert.equal(await page.locator('[data-review-detail]').count(), 0, '空态不得显示其他岗位详情')
      assert.equal(await page.locator('#review-channel').inputValue(), mount.channel, '空态仍显示当前平台')
      const emptyText = await page.locator('body').innerText()
      for (const other of ['Synthetic Offer', 'Synthetic JobsDB', 'Synthetic Boss'])
        assert.equal(emptyText.includes(other), false, `空态不得混入其他平台岗位：${other}`)
      assert.equal(emptyText.includes(CHANNEL_LABELS[mount.channel]), true, '空态必须显示当前平台渠道')
    }
    await settle(page)
    await page.screenshot({ path: join(screenshots, `review-${mount.entry}.png`), fullPage: true })

    assertLocalReadOnly(log, `${mount.path} → 审核`)
    assert.equal(log.state.length, 0, `${mount.path} 落地审核后不得请求 /state`)
    assert.deepEqual(errors, [])
    recordNetwork(`platform-${mount.entry}-entry`, log)
    await context.close()
  }

  // 3) 旧书签 /platforms：状态接口 503 时静态表与“未连接”仍可见，侧栏不再链接它。
  {
    const { context, page, log, errors } = await openPage()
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
    assert.equal(log.state.length > 0, true, '兼容页可继续自己的运行时状态读取')
    assertLocalReadOnly(log, '/platforms 断网', { allowState: true })
    await settle(page)
    await page.screenshot({ path: join(screenshots, 'platforms-503.png'), fullPage: true })
    assert.deepEqual(errors, [])
    recordNetwork('platforms-legacy-503', log)
    await context.close()
  }

  const networkPath = join(screenshots, 'platform-entry-network.json')
  await writeFile(networkPath, JSON.stringify(networkLog, null, 2))
  console.log(JSON.stringify({
    network: networkPath,
    screenshots: [
      join(screenshots, 'workbench-review-all.png'),
      join(screenshots, 'workbench-channel-offertoday.png'),
      join(screenshots, 'workbench-channel-jobsdb.png'),
      join(screenshots, 'workbench-review-back.png'),
      join(screenshots, 'platform-boss.png'),
      join(screenshots, 'review-boss.png'),
      join(screenshots, 'review-liepin.png'),
      join(screenshots, 'review-job51.png'),
      join(screenshots, 'review-zhilian.png'),
      join(screenshots, 'platforms-503.png'),
    ],
    checks: '7 sibling entries each once / no 平台导航 / OfferToday+JobsDB deep links keep url-sidebar-cards consistent after refresh / 4 config pages single 查看该平台岗位 link → own channel + empty state / /platforms 503 static table / zero external, zero writes, zero platform actions, zero /state while reviewing',
  }, null, 2))
} finally {
  if (browser) await browser.close()
  staticServer.close()
}
