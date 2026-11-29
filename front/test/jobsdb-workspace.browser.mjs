// Run against the static export with the existing local Playwright installation.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({ args: process.env.PLAYWRIGHT_SINGLE_PROCESS === 'true' ? ['--single-process'] : [] })
const origin = 'https://jobsdb-workspace.example.test'
const statePath = '/api/workbench/state?refreshMatching=false'
const loginPath = '/api/workbench/jobsdb/login'
const reviewPath = '/api/workbench/review-cards?channel=JOBSDB'
const task = {
  id: 'task', attemptId: 'exact', jobId: '701', channel: 'JOBSDB', kind: 'APPLICATION',
  title: '合成待核实岗位', company: '合成公司', state: 'UNKNOWN', events: [], outboundClaim: 'grant',
  deliveryOutcome: { cvActuallyReceived: 'unknown', attemptDisposition: 'claimed' },
}
const submitted = { ...task, id: 'task-submitted', attemptId: 'submitted', jobId: '705', title: '合成已提交岗位', state: 'SUBMITTED' }
const history = [
  { id: '701', attemptId: 'exact', status: 'UNKNOWN', updated_at: '2026-01-05', provenance: 'workbench' },
  { id: '702', attemptId: 'Exact', status: 'SUBMITTED', updated_at: '2026-01-04', provenance: 'cli' },
  { id: '703', status: 'SUBMITTED', updated_at: '2026-01-03', provenance: 'ORIGINAL_LEDGER' },
  { id: '704', status: 'SUBMITTED', updated_at: '2026-01-02', provenance: 'DIRECT_FROZEN_CLI' },
  ...Array.from({ length: 100 }, (_, index) => ({ id: `older-${index}`, status: 'SUBMITTED', updated_at: '2026-01-01', provenance: 'ORIGINAL_LEDGER' })),
]
const snapshot = {
  candidates: { jobs: [{ channel: 'JOBSDB' }, { channel: 'BOSS' }] },
  tasks: [task, submitted, { ...task, id: 'foreign', channel: 'BOSS', title: '其他渠道岗位' }],
  jobsdbAttempts: [{ id: 'old-workbench', status: 'UNKNOWN', at: '2025-12-01' }],
  scope: { authorizations: [{ id: 'grant', status: 'CONSUMED', taskId: 'task', attemptId: 'exact', request: { action: 'APPLY' } }] },
  platforms: { jobsdbHistory: history },
}
const fixtureCard = { candidateId: 'fake-card', channel: 'JOBSDB', company: '卡片公司', title: '合成岗位卡', url: 'https://example.test/job',
  region: 'HK', language: 'en', status: 'NOT_ANALYZED', requirements: [], preparation: { status: 'NOT_PREPARED' } }
const requests = []
const unexpected = []
let stateMode = 'ok'
let loginStatus = 'IDLE'
let rejectLogin = true
const login = () => ({ loginStatus, cliConfigured: true, profileStatus: 'CHECK_AT_READ', profileReason: '合成独立 profile 已存在', windowSeconds: 120 })

const context = await browser.newContext({ serviceWorkers: 'block' })
try {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname + url.search
    const method = request.method()
    if (url.origin === origin && path === '/api/health' && method === 'GET') return route.fulfill({ json: { status: 'ok' } })
    if (url.origin !== origin || (url.pathname.startsWith('/api/') && ![statePath, loginPath, reviewPath].includes(path))) {
      unexpected.push(`${method} ${request.url()}`)
      return route.abort()
    }
    if ([statePath, loginPath, reviewPath].includes(path)) requests.push({ method, path, body: request.postData() })
    if (path === loginPath && method === 'GET') return route.fulfill({ json: login() })
    if (path === loginPath && method === 'POST') {
      if (rejectLogin) return route.fulfill({ status: 409, json: { reason: 'PROFILE_IN_USE', error: '合成 profile 正在使用' } })
      loginStatus = 'WAITING_FOR_USER'
      return route.fulfill({ status: 202, json: login() })
    }
    if (path === reviewPath && method === 'GET') return route.fulfill({ json: { cards: [fixtureCard] } })
    if (path === statePath && method === 'GET') {
      if (stateMode === 'offline') return route.fulfill({ status: 503, json: { error: '合成状态失败' } })
      if (stateMode === 'ledger-error') return route.fulfill({ json: { ...snapshot, platforms: { jobsdbError: '合成账本失败' } } })
      if (stateMode === 'attempt-error') return route.fulfill({ json: { ...snapshot, tasks: null } })
      if (stateMode === 'empty') return route.fulfill({ json: { ...snapshot, tasks: [], jobsdbAttempts: [], platforms: { jobsdbHistory: [] } } })
      return route.fulfill({ json: snapshot })
    }
    const file = url.pathname === '/jobsdb' ? '/jobsdb.html' : url.pathname
    const body = await readFile(new URL(`../out${file}`, import.meta.url)).catch(() => null)
    const contentType = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[extname(file)]
    return body ? route.fulfill({ body, contentType }) : route.fulfill({ status: 404 })
  })

  const page = await context.newPage()
  await page.clock.install()
  const tab = name => page.getByRole('tab', { name, exact: true })
  const attempts = page.getByRole('region', { name: '执行尝试', exact: true })
  const ledger = page.getByRole('region', { name: '原始账本', exact: true })
  const reads = () => requests.filter(({ path }) => path === statePath)
  const writes = () => requests.filter(({ method }) => method !== 'GET')

  await page.goto(origin + '/jobsdb')
  await page.getByText('合成独立 profile 已存在').waitFor()
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['平台配置', '投递分析', '岗位审核', '执行审计'])
  assert.equal(await tab('平台配置').getAttribute('aria-selected'), 'true')
  assert.equal(reads().length, 0)
  assert.equal(writes().length, 0)
  await page.getByText('使用终端确认登录').click()
  await page.getByText(/回到终端按 Enter/).waitFor()
  const openLogin = page.getByRole('button', { name: '打开 JobsDB 登录' })
  await openLogin.click()
  await page.getByRole('alert').filter({ hasText: '合成 profile 正在使用' }).waitFor()
  rejectLogin = false
  await openLogin.click()
  await page.getByText('请在可见浏览器中完成登录', { exact: true }).waitFor()
  assert.equal(await openLogin.isDisabled(), true)
  loginStatus = 'CONNECTED'
  await page.clock.runFor(1700)
  await page.getByText('上次观察已核实登录').waitFor()

  const reviewStart = requests.length
  await tab('岗位审核').click()
  await page.getByRole('button', { name: /合成岗位卡/ }).click()
  await page.getByRole('region', { name: '岗位详情' }).getByRole('heading', { name: '合成岗位卡' }).waitFor()
  assert.equal(await page.getByLabel('平台渠道').count(), 0)
  await page.getByRole('group', { name: '状态筛选' }).getByRole('button', { name: '全部' }).click()
  await page.getByRole('button', { name: '刷新岗位卡' }).click()
  await page.getByRole('button', { name: /合成岗位卡/ }).waitFor()
  assert.deepEqual(requests.slice(reviewStart).map(({ path }) => path), [reviewPath, reviewPath])

  stateMode = 'ledger-error'
  await tab('投递分析').click()
  const analysis = page.getByRole('tabpanel', { name: '投递分析' })
  const metrics = analysis.locator('dl > div')
  await metrics.last().waitFor()
  assert.deepEqual(await metrics.locator('dt').allTextContents(), ['候选', '任务', '已记录提交', '已核实送达'])
  assert.deepEqual(await metrics.locator('dd:first-of-type').allTextContents(), ['1', '2', '1', '0'])
  assert.equal(await analysis.getByRole('alert').count(), 0)
  stateMode = 'offline'
  await analysis.getByRole('button', { name: '刷新' }).click()
  await analysis.getByRole('alert').filter({ hasText: '合成状态失败' }).waitFor()
  assert.equal(await metrics.count(), 0)

  stateMode = 'ledger-error'
  const beforeAudit = reads().length
  await tab('执行审计').click()
  await attempts.getByRole('button', { name: /合成待核实岗位/ }).click()
  await attempts.getByText('结果待核实', { exact: true }).first().waitFor()
  for (const label of ['申请受理', 'CV 实收', '原生占位']) await attempts.getByText(label, { exact: true }).waitFor()
  await attempts.getByText('申请 · APPLY', { exact: true }).waitFor()
  assert.equal(await attempts.getByText('发送简历 · SEND_CV', { exact: true }).count(), 0)
  await attempts.getByText('旧工作台执行记录').waitFor()
  await ledger.getByRole('alert').filter({ hasText: '合成账本失败' }).waitFor()
  assert.equal(await attempts.getByRole('alert').count(), 0)
  assert.equal(await attempts.getByText('其他渠道岗位').count(), 0)
  await page.clock.runFor(8000)
  assert.equal(reads().length - beforeAudit, 1)

  stateMode = 'ok'
  await ledger.getByRole('button', { name: '重试' }).click()
  await ledger.getByText('关联执行尝试 exact', { exact: true }).waitFor()
  assert.equal(await ledger.getByRole('listitem').count(), 100)
  await ledger.getByText('Attempt Exact · 未关联', { exact: true }).waitFor()
  for (const provenance of ['ORIGINAL_LEDGER', 'DIRECT_FROZEN_CLI']) {
    await ledger.getByRole('listitem').filter({ hasText: provenance }).filter({ hasText: '无 attemptId · 未关联' }).first().waitFor()
  }
  await attempts.getByRole('region', { name: '执行尝试详情' }).waitFor()

  stateMode = 'attempt-error'
  await attempts.getByRole('button', { name: '刷新' }).click()
  await attempts.getByRole('alert').filter({ hasText: '执行尝试记录不可用' }).waitFor()
  await ledger.getByText('关联执行尝试 exact', { exact: true }).waitFor()

  stateMode = 'offline'
  await tab('平台配置').click()
  await tab('执行审计').click()
  for (const section of [attempts, ledger]) await section.getByRole('alert').filter({ hasText: '合成状态失败' }).waitFor()
  stateMode = 'empty'
  await attempts.getByRole('button', { name: '重试' }).click()
  await attempts.getByText('JobsDB 暂无执行尝试。').waitFor()
  await ledger.getByRole('alert').filter({ hasText: '合成状态失败' }).waitFor()
  await ledger.getByRole('button', { name: '重试' }).click()
  await ledger.getByText('JobsDB 暂无原始账本记录。').waitFor()

  assert.deepEqual(unexpected, [])
  assert.deepEqual(writes(), Array.from({ length: 2 }, () => ({ method: 'POST', path: loginPath, body: null })))
  console.log('jobsdb-workspace browser: four tabs, explicit login, review isolation, four metrics, independent audit sections and exact attempt linkage passed')
} finally {
  await context.close()
  await browser.close()
}
