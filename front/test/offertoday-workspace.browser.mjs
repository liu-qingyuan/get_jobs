// Run against front/out with an existing Playwright installation.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({
  args: process.env.PLAYWRIGHT_SINGLE_PROCESS === 'true' ? ['--single-process', '--in-process-gpu'] : [],
})
const origin = 'https://offertoday-workspace.example.test'
const connectPath = '/api/workbench/offertoday/connect'
const reviewPath = '/api/workbench/review-cards?channel=OFFERTODAY'
const statePath = '/api/workbench/state?refreshMatching=false'

const card = {
  candidateId: 'candidate-1', channel: 'OFFERTODAY', region: 'HK', language: 'en',
  title: '合成审核岗位', company: '合成公司', description: '合成 JD 正文', descriptionComplete: true,
  status: 'NOT_ANALYZED', verdict: 'UNDETERMINED', requirements: [], preparation: { status: 'NOT_PREPARED' },
}
const contactReceipt = {
  jobId: 'job-1', attemptId: 'attempt-1', conversationId: 'conversation-1', messageId: 'message-1',
  proof: '独立联系证据', initialMessageSha256: 'frozen-message-hash',
}
const delivered = {
  id: 'task-1', kind: 'APPLICATION', channel: 'OFFERTODAY', state: 'SUBMITTED', title: '送达岗位', company: '合成公司',
  attemptId: 'attempt-1', claimedAttemptId: 'attempt-1', platformJobId: 'job-1', events: [],
  snapshot: { initialMessageSha256: 'frozen-message-hash', resume: { sha256: 'frozen-cv-hash' } },
  contactReceipt, cvReceipt: { ...contactReceipt, messageId: 'message-2', proof: '独立附件证据', resumeSha256: 'frozen-cv-hash' },
}
const snapshot = {
  tasks: [delivered, { ...delivered, id: 'task-2', attemptId: 'attempt-2', title: '待核实回执岗位' },
    { ...delivered, id: 'task-3', attemptId: 'attempt-3', state: 'UNKNOWN', title: '待核实尝试' },
    { ...delivered, id: 'task-4', channel: 'BOSS', title: '其他平台任务' }],
  scope: { authorizations: [] },
  candidates: { jobs: [1, 2, 3, 4].map(id => ({ id, channel: 'OFFERTODAY' })).concat({ id: 5, channel: 'BOSS' }) },
  platforms: { jobsdbHistory: [{ id: '合成原始账本行', status: 'SUBMITTED' }] },
}

const requests = []
const blocked = []
let connectionSucceeds = false
let stateMode = 'ready'
const context = await browser.newContext({ serviceWorkers: 'block' })
try {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname + url.search
    const method = request.method()
    if (url.origin !== origin) {
      blocked.push(request.url())
      return route.abort()
    }
    if (method === 'GET' && path === '/api/health') return route.fulfill({ json: { status: 'UP' } })
    if (url.pathname.startsWith('/api/')) {
      requests.push({ method, path, body: request.postData() })
      if (method === 'GET' && path === reviewPath) {
        return route.fulfill({ json: { cards: [card, { ...card, candidateId: 'foreign', channel: 'BOSS', title: '其他平台岗位卡' }] } })
      }
      if (method === 'GET' && path === statePath) {
        if (stateMode === 'error') return route.fulfill({ status: 503, json: { error: '合成只读状态错误' } })
        return route.fulfill({ json: stateMode === 'empty' ? { ...snapshot, tasks: [] } : snapshot })
      }
      if (method === 'POST' && path === connectPath) {
        return connectionSucceeds ? route.fulfill({ json: { status: 'ATTACHED' } })
          : route.fulfill({ status: 409, json: { error: '合成附着失败' } })
      }
      blocked.push(`${method} ${path}`)
      return route.fulfill({ status: 404 })
    }
    const file = url.pathname === '/offertoday' ? '/offertoday.html' : url.pathname
    const body = await readFile(new URL(`../out${file}`, import.meta.url)).catch(() => null)
    const contentType = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[extname(file)]
    return body ? route.fulfill({ body, contentType }) : route.fulfill({ status: 404 })
  })

  const page = await context.newPage()
  await page.clock.install()
  const tab = name => page.getByRole('tab', { name, exact: true })
  const audit = page.getByRole('region', { name: '执行尝试', exact: true })
  const readPaths = () => requests.filter(({ method }) => method === 'GET').map(({ path }) => path)
  const writes = () => requests.filter(({ method }) => method !== 'GET')
  // A URL channel parameter must never change the workspace's review channel.
  await page.goto(origin + '/offertoday?channel=BOSS')
  assert.equal(await tab('平台配置').getAttribute('aria-selected'), 'true')
  await page.getByText('尚未核实 Chrome 附着状态。').waitFor()
  assert.deepEqual(requests, [])

  await tab('岗位审核').click()
  await page.getByText('合成 JD 正文').waitFor()
  assert.equal(await page.getByRole('combobox', { name: '平台渠道' }).count(), 0)
  assert.equal(await page.getByText('其他平台岗位卡').count(), 0)
  await page.getByRole('button', { name: '未分析', exact: true }).click()
  await page.getByRole('button', { name: /合成审核岗位/ }).click()
  assert.deepEqual(readPaths(), [reviewPath])
  await page.getByRole('button', { name: '刷新岗位卡' }).click()
  await page.getByText('合成 JD 正文').waitFor()
  assert.deepEqual(readPaths(), [reviewPath, reviewPath])
  assert.deepEqual(writes(), [])

  await tab('平台配置').click()
  const attach = page.getByRole('button', { name: '附着现有 Chrome', exact: true })
  await attach.click()
  await page.getByRole('alert').filter({ hasText: '合成附着失败' }).waitFor()
  connectionSucceeds = true
  await attach.click()
  await page.getByRole('status').filter({ hasText: 'Chrome 附着步骤已完成。平台登录会话和投递能力仍待核实。' }).waitFor()

  await tab('投递分析').click()
  await page.getByText('已核实送达数', { exact: true }).waitFor()
  assert.deepEqual(await page.locator('dl dt').allTextContents(), ['候选数', '任务数', '已记录提交数', '已核实送达数'])
  assert.deepEqual(await page.locator('dl dd').allTextContents(), ['4', '3', '2', '1'])
  assert.equal(await page.locator('canvas').count(), 0)
  assert.deepEqual(readPaths(), [reviewPath, reviewPath, statePath])

  await tab('执行审计').click()
  await audit.getByRole('button', { name: /送达岗位/ }).click()
  await audit.getByText('联系回执', { exact: true }).waitFor()
  await audit.getByText('简历送达回执', { exact: true }).waitFor()
  await audit.getByText(/独立联系证据/).waitFor()
  await audit.getByText(/独立附件证据/).waitFor()
  assert.deepEqual(await page.getByRole('tabpanel').getByRole('heading', { level: 2 }).allTextContents(), ['执行尝试'])
  for (const text of ['其他平台任务', '合成原始账本行', '合成 JD 正文']) {
    assert.equal(await audit.getByText(text, { exact: true }).count(), 0)
  }
  await audit.getByRole('button', { name: /待核实回执岗位/ }).click()
  await audit.getByText('简历送达回执缺少本次尝试的有效绑定').waitFor()
  await page.clock.runFor(3300)
  assert.deepEqual(readPaths(), [reviewPath, reviewPath, statePath, statePath])
  stateMode = 'empty'
  await audit.getByRole('button', { name: '刷新', exact: true }).click()
  await audit.getByText('OfferToday HK 暂无执行尝试。').waitFor()
  assert.equal(await audit.getByText('简历送达回执', { exact: true }).count(), 0)

  stateMode = 'error'
  await tab('投递分析').click()
  await page.getByRole('alert').filter({ hasText: '合成只读状态错误' }).waitFor()
  assert.equal(await page.locator('dl dd').count(), 0)
  await tab('平台配置').click()
  await page.getByText(/Chrome 附着步骤已完成/).waitFor()

  assert.deepEqual(readPaths(), [reviewPath, reviewPath, statePath, statePath, statePath, statePath])
  assert.deepEqual(writes(), Array(2).fill({ method: 'POST', path: connectPath, body: null }))
  assert.deepEqual(blocked, [])
  console.log('OfferToday browser: tabs, explicit attachment, four metrics, fixed review and read-only audit passed')
} finally {
  await browser.close()
}
