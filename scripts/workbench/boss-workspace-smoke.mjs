// From the repository root, after `cd front && npm run build`:
// PLAYWRIGHT_MODULE=/path/to/playwright/index.js node scripts/workbench/boss-workspace-smoke.mjs
// PLAYWRIGHT_CHROMIUM_EXECUTABLE can point to an existing Chromium binary.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to an installed Playwright module')
const { default: { chromium } } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href)
const origin = 'http://workbench.test'
const out = resolve('front/out')
const chartBundle = 'chart.umd.min.js'
const chartUrl = `https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/${chartBundle}`
const streamPath = '/api/jobs/login-status/stream'
const reviewPath = 'GET /api/workbench/review-cards?channel=BOSS'
const allReviewPath = 'GET /api/workbench/review-cards'
const auditStatePath = 'GET /api/workbench/state?refreshMatching=false'
const calls = []
const unexpected = []
const card = {
  candidateId: 'boss-no-evidence', channel: 'BOSS', company: '合成公司', title: '依据为空的岗位',
  region: 'MAINLAND', language: 'zh', status: 'ANALYSIS_READY', verdict: 'UNDETERMINED',
  requirements: [], preparation: { status: 'NOT_PREPARED' },
}
const cards = [
  card,
  { ...card, candidateId: 'boss-error', title: '分析异常的岗位', status: 'ANALYSIS_EXCEPTION' },
  { ...card, candidateId: 'boss-ineligible', title: '不在范围的岗位', status: 'INELIGIBLE' },
  { ...card, candidateId: 'other', channel: 'JOBSDB', title: '其他渠道岗位' },
]
const auditTask = {
  id: 'boss-audit-task', attemptId: 'boss-audit-attempt', platformJobId: 'boss-audit-job',
  channel: 'BOSS', kind: 'APPLICATION', company: '合成公司', title: '合成 Boss 执行尝试',
  state: 'UNKNOWN', events: [], description: '仅供测试的 JD 要求',
}
let keywords = '原配置'
let emptyReview = false
let releaseConfig
const initialConfig = new Promise(resolveConfig => { releaseConfig = resolveConfig })
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  args: process.argv.slice(2),
})
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(({ streamPath }) => {
    window.loginStreams = []
    window.EventSource = class extends EventTarget {
      constructor(url) {
        super()
        const target = new URL(url, location.origin)
        if (target.href !== `${location.origin}${streamPath}`) throw new Error(`Unexpected stream ${url}`)
        window.loginStreams.push(this)
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('connected', { data: '{"bossLoggedIn":false}' })))
      }
      close() { this.closed = true }
    }
  }, { streamPath })
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const call = `${request.method()} ${url.pathname}${url.search}`
    // Existing AnalysisContent loads Chart.js from a CDN. Serve the installed asset offline.
    if (request.method() === 'GET' && url.href === chartUrl) {
      return route.fulfill({ path: resolve('front/node_modules/chart.js/dist', chartBundle) })
    }
    if (url.origin !== origin) {
      unexpected.push(request.url())
      return route.abort()
    }
    if (!url.pathname.startsWith('/api/') && request.method() === 'HEAD') return route.fulfill({ status: 404 })
    if (!url.pathname.startsWith('/api/') && request.method() === 'GET') {
      const page = ['/boss', '/boss/analysis', '/workbench'].includes(url.pathname)
      return route.fulfill({ path: `${out}${url.pathname}${page ? '.html' : ''}` }).catch(() => route.fulfill({ status: 404 }))
    }
    calls.push(call)
    if (call === reviewPath) return route.fulfill({ json: { cards: emptyReview ? [cards.at(-1)] : cards } })
    if (call === allReviewPath) return route.fulfill({ json: { cards } })
    if (call === auditStatePath) return route.fulfill({ json: {
      tasks: [auditTask], scope: { authorizations: [] }, candidates: { jobs: [] }, jobsdbAttempts: [], platforms: {},
    } })
    if (call === 'GET /api/boss/config') {
      await initialConfig
      return route.fulfill({ json: { config: { keywords } } })
    }
    if (call === 'PUT /api/boss/config') {
      keywords = request.postDataJSON().keywords
      return route.fulfill({ json: {} })
    }
    if (call === 'POST /api/cookie/save?platform=boss') return route.fulfill({ json: {} })
    if (call === 'GET /api/health') return route.fulfill({ json: { status: 'UP' } })
    if (request.method() === 'GET' && url.pathname === '/api/boss/list') return route.fulfill({ json: { items: [], total: 0 } })
    if (request.method() === 'GET' && url.pathname === '/api/boss/stats') return route.fulfill({ json: {
      kpi: { total: 0, delivered: 0, pending: 0, filtered: 0, failed: 0 },
      charts: {
        byStatus: [], byCity: [], byIndustry: [], byCompany: [], byExperience: [], byDegree: [],
        salaryBuckets: [], dailyTrend: [], hrActivity: [],
      },
    } })
    unexpected.push(call)
    return route.fulfill({ status: 404 })
  })

  const page = await context.newPage()
  page.on('pageerror', error => unexpected.push(error.message))
  const tab = name => page.getByRole('tab', { name, exact: true })
  const reviewReads = () => calls.filter(call => call === reviewPath).length
  const refresh = () => page.getByRole('button', { name: '刷新岗位卡' }).click()
  const detail = page.getByRole('region', { name: '岗位详情' })
  const input = page.getByLabel('搜索关键词', { exact: true })

  assert.equal((await page.goto(`${origin}/boss`)).status(), 200)
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['平台配置', '投递分析', '岗位审核', '执行审计'])
  assert.equal(await tab('平台配置').getAttribute('aria-selected'), 'true')
  const openLogin = page.getByRole('button', { name: '打开 Boss 登录浏览器' })
  await openLogin.waitFor()
  assert.equal(await openLogin.isDisabled(), true)
  assert.equal(await page.getByRole('button', { name: '退出登录' }).isDisabled(), true)
  releaseConfig()
  await input.waitFor()
  assert.equal(reviewReads(), 0)
  await input.fill('未保存的关键词')

  await tab('执行审计').click()
  await page.getByText('合成 Boss 执行尝试', { exact: true }).waitFor()
  await page.getByText('合成公司 · 结果待核实', { exact: true }).waitFor()
  assert.equal(calls.filter(call => call === auditStatePath).length, 1, '执行审计只读一次状态')
  await page.evaluate(() => window.loginStreams[0].dispatchEvent(new MessageEvent('login-status', {
    data: '{"platform":"boss","isLoggedIn":true}',
  })))
  await page.getByRole('button', { name: '开始单岗核验' }).waitFor()

  await tab('岗位审核').click()
  await detail.getByText('暂无分析依据', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('平台渠道').count(), 0)
  assert.equal(await page.getByText('其他渠道岗位').count(), 0)
  await page.getByRole('button', { name: /分析异常的岗位/ }).click()
  await detail.getByText('分析异常，未生成缺口记录。').waitFor()
  await page.getByRole('button', { name: '不适用', exact: true }).click()
  await detail.getByText('当前不适用，未计算简历缺口。').waitFor()
  assert.equal(reviewReads(), 1, '详情与筛选共用已读卡片')
  emptyReview = true
  await refresh()
  await page.getByRole('heading', { name: 'Boss 暂无候选岗位' }).waitFor()
  assert.equal(reviewReads(), 2)

  await tab('投递分析').click()
  await page.getByRole('tabpanel', { name: '投递分析' }).getByText('筛选与操作').waitFor()
  await tab('平台配置').click()
  assert.equal(await input.inputValue(), '未保存的关键词')
  assert.equal(calls.filter(call => call === 'GET /api/boss/config').length, 1)
  assert.deepEqual(calls.filter(call => /^(PUT|POST) /.test(call)), [])

  await page.getByRole('button', { name: '保存配置' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText(/配置已保存/).waitFor()
  await dialog.getByRole('button', { name: '知道了' }).click()
  await tab('岗位审核').click()
  await page.getByRole('heading', { name: 'Boss 暂无候选岗位' }).waitFor()
  assert.equal(reviewReads(), 3)
  assert.deepEqual(await page.evaluate(() => window.loginStreams.map(stream => !!stream.closed)), [false])
  assert.deepEqual(calls.filter(call => /^(PUT|POST) /.test(call)), [
    'PUT /api/boss/config', 'POST /api/cookie/save?platform=boss',
  ])

  assert.equal((await page.goto(`${origin}/boss/analysis`)).status(), 200)
  await page.getByRole('heading', { name: 'Boss 投递分析', exact: true }).waitFor()
  await page.getByText('筛选与操作').waitFor()

  emptyReview = false
  assert.equal((await page.goto(`${origin}/workbench?channel=BOSS`)).status(), 200)
  await detail.getByText('暂无分析依据', { exact: true }).waitFor()
  const channel = page.getByLabel('平台渠道')
  assert.equal(await channel.inputValue(), 'BOSS')
  await channel.selectOption('')
  await page.getByRole('button', { name: /其他渠道岗位/ }).waitFor()
  assert.deepEqual(unexpected, [], '零真实外部流量、审核零 /state、审计一次只读 /state、零任务/claim/Runner 请求')
  console.log('Boss static workspace Playwright: four tabs, fixed review, draft, login/Cookie, legacy analysis and global review passed')
} finally {
  await browser.close()
}
