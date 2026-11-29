// Run after next build using an existing Playwright installation (no app dependency).
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({
  args: process.env.PLAYWRIGHT_SINGLE_PROCESS === 'true' ? ['--single-process'] : [],
})
const origin = 'https://audit.example.test'
const statePath = '/api/workbench/state?refreshMatching=false'
const task = {
  id: 'draft-task', attemptId: 'draft-attempt', platformJobId: 'draft-job', channel: 'BOSS',
  kind: 'APPLICATION', company: '合成公司', title: '待核准岗位', state: 'APPROVED',
  packageId: 'synthetic-package', snapshot: { resume: { sha256: 'cv' } }, events: [],
  description: '仅供测试的 JD 要求',
}
const unknown = {
  ...task, id: 'unknown-task', attemptId: 'unknown-attempt', platformJobId: 'unknown-job',
  title: '待核实岗位', state: 'UNKNOWN', outboundClaim: 'claim-1',
  events: [{ id: 'event-1', type: 'PROGRESS', message: '合成退出证据', evidence: '仅供测试的运行凭证', source: 'agent' }],
}
const contacted = {
  ...task, id: 'contact-task', attemptId: 'contact-attempt', platformJobId: 'contact-job',
  title: '自动首联岗位', state: 'CONTACTED', outboundClaim: 'contact-claim', claimedAttemptId: 'contact-attempt',
  bossMessageApproval: {
    taskId: 'contact-task', attemptId: 'contact-attempt', source: 'AUTO_POLICY', decision: 'AUTO_CONTACT', messageSha256: 'auto-body-hash',
  },
  contactReceipt: {
    jobId: 'contact-job', attemptId: 'contact-attempt', contactMode: 'APPROVED_MESSAGE',
    initialMessageSha256: 'auto-body-hash', proof: '合成首联回执',
  },
}
const needsInput = { ...task, id: 'needs-input', attemptId: 'needs-input', title: '待处理策略岗位', state: 'NEEDS_INPUT' }
const manualTask = { ...task, id: 'legacy-task', attemptId: undefined, title: '旧人工岗位', packageId: undefined }
const approval = {
  taskId: task.id, attemptId: task.attemptId, platformJobId: task.platformJobId,
  version: 1, source: 'USER_REVIEW', message: '您好，  这是一条合成招呼。\n第二行。 ', messageSha256: 'approved-body-hash',
}
const snapshot = {
  tasks: [unknown, contacted, task, needsInput, manualTask, { ...task, id: 'foreign-task', channel: 'OFFERTODAY', title: '其他渠道岗位' }],
  scope: { authorizations: [{
    id: 'claim-1', taskId: unknown.id, attemptId: unknown.attemptId, status: 'CONSUMED', request: { action: 'CONTACT' },
  }, {
    id: 'contact-claim', taskId: contacted.id, attemptId: contacted.attemptId, status: 'CONSUMED', request: { action: 'CONTACT' },
  }] },
  platforms: { jobsdbError: '合成原账本错误' },
  candidates: { jobs: [{ title: task.title, analysis: { verdictReasons: ['仅供测试的审核建议'] } }] },
}
const requests = []
const external = []
let mode = 'ok'
const context = await browser.newContext({ serviceWorkers: 'block' })
try {
  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) {
      external.push(url.href)
      return route.abort()
    }
    if (url.pathname.startsWith('/api/')) {
      const method = request.method()
      const path = url.pathname + url.search
      requests.push({ method, path, body: request.postDataJSON() })
      if (method === 'GET' && path === statePath) {
        if (mode === 'offline') return route.fulfill({ status: 503, json: { error: '合成状态读取错误' } })
        return route.fulfill({ json: mode === 'bad-projections'
          ? { ...snapshot, scope: null, tasks: [{ ...unknown, events: [null, ...unknown.events] }, task] } : snapshot })
      }
      if (method === 'POST' && path === '/api/workbench/boss/approve-message') {
        return route.fulfill({ json: { ...task, bossMessageApproval: approval, bossMessageApprovalValid: true } })
      }
      if (method === 'POST' && path === '/api/workbench/tasks/unknown-task/events') {
        return route.fulfill({ json: {
          ...unknown, events: [...unknown.events, { id: 'manual', ...request.postDataJSON(), source: 'user' }],
        } })
      }
      if (url.pathname.endsWith('/stream')) return route.fulfill({ contentType: 'text/event-stream', body: '' })
      return route.fulfill({ status: 503, json: { error: '合成 API 未配置此接口' } })
    }
    const path = url.pathname === '/boss' ? '/boss.html' : url.pathname
    const body = await readFile(new URL(`../out${path}`, import.meta.url)).catch(() => null)
    const contentType = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' }[extname(path)]
    return body ? route.fulfill({ body, contentType }) : route.fulfill({ status: 404 })
  })

  const page = await context.newPage()
  const reads = () => requests.filter(({ path }) => path.startsWith('/api/workbench/state'))
  const writes = () => requests.filter(({ method }) => method !== 'GET')
  const audit = page.getByRole('region', { name: '执行尝试', exact: true })
  const tab = name => page.getByRole('tab', { name, exact: true })
  const openAttempt = title => audit.getByRole('button', { name: new RegExp(title) }).click()

  await page.goto(origin + '/boss')
  await tab('平台配置').waitFor()
  assert.equal(reads().length, 0)
  await tab('执行审计').click()
  await openAttempt('待核实岗位')
  await audit.getByText('合成退出证据').waitFor()
  await audit.getByText('claim-1', { exact: true }).waitFor()
  assert.ok(await audit.getByText('结果待核实', { exact: true }).count())
  assert.ok(await audit.getByText('缺少简历送达回执').count())
  assert.equal(await audit.getByRole('button', { name: '显式核准当前完整正文' }).count(), 0)
  for (const text of ['其他渠道岗位', task.description, '仅供测试的审核建议', '合成原账本错误']) {
    assert.equal(await audit.getByText(text, { exact: true }).count(), 0, text)
  }
  await page.waitForTimeout(3300)
  assert.deepEqual(reads(), [{ method: 'GET', path: statePath, body: null }])
  assert.deepEqual(writes(), [])

  await openAttempt('自动首联岗位')
  const detail = audit.getByRole('region', { name: '执行尝试详情' })
  await detail.getByText('已首联（未投递）', { exact: true }).waitFor()
  await detail.getByText('审批来源：AUTO_POLICY（自动首联）', { exact: true }).waitFor()
  await detail.getByText('决策：AUTO_CONTACT', { exact: true }).waitFor()
  await detail.getByText('联系回执', { exact: true }).waitFor()
  assert.equal(await detail.getByText(/已记录提交|简历已送达|简历送达回执/).count(), 0)

  await openAttempt('旧人工岗位')
  assert.ok((await audit.getByLabel('事件类型').locator('option').allTextContents()).includes('进展'))
  await openAttempt('待处理策略岗位')
  assert.deepEqual(await audit.getByLabel('事件类型').locator('option').allTextContents(), ['人工核对雇主状态'])
  await openAttempt('待核准岗位')
  assert.deepEqual(await audit.getByLabel('事件类型').locator('option').allTextContents(), ['人工核对雇主状态'])
  await audit.getByRole('textbox', { name: /完整正文/ }).fill(approval.message)
  const approve = audit.getByRole('button', { name: '显式核准当前完整正文' })
  page.once('dialog', dialog => dialog.dismiss())
  await approve.click()
  assert.deepEqual(writes(), [])
  page.once('dialog', async dialog => {
    assert.ok(dialog.message().includes(approval.message))
    await dialog.accept()
  })
  await approve.click()
  await audit.getByText(/已核准 v1/).first().waitFor()
  await detail.getByText('审批来源：USER_REVIEW（人工核准）', { exact: true }).waitFor()
  assert.deepEqual(writes(), [{ method: 'POST', path: '/api/workbench/boss/approve-message', body: {
    taskId: task.id, message: approval.message,
  } }])

  await openAttempt('待核实岗位')
  await audit.getByLabel('事件类型').selectOption('EMPLOYER_STATUS')
  await audit.getByLabel('人工查到的招聘状态').fill('合成招聘状态')
  await audit.getByRole('button', { name: '记录人工报告' }).click()
  assert.equal(writes().length, 1)
  await audit.getByLabel(/证据 \/ 回执/).fill('合成人工核对来源')
  await audit.getByRole('button', { name: '记录人工报告' }).click()
  await audit.getByText('合成招聘状态', { exact: true }).waitFor()
  assert.deepEqual(writes()[1], { method: 'POST', path: '/api/workbench/tasks/unknown-task/events', body: {
    type: 'EMPLOYER_STATUS', message: '合成招聘状态', evidence: '合成人工核对来源',
  } })
  assert.equal(reads().length, 1)

  await tab('平台配置').click()
  mode = 'offline'
  await tab('执行审计').click()
  await audit.getByRole('alert').filter({ hasText: '合成状态读取错误' }).waitFor()
  assert.equal(reads().length, 2)
  mode = 'bad-projections'
  await audit.getByRole('button', { name: '重试' }).click()
  await openAttempt('待核实岗位')
  await audit.getByRole('alert').filter({ hasText: '授权记录不可用' }).waitFor()
  await audit.getByRole('alert').filter({ hasText: '部分事件记录不可用' }).waitFor()
  await audit.getByText('合成退出证据').waitFor()
  assert.ok(await audit.getByText('缺少简历送达回执').count())
  assert.equal(reads().length, 3)
  assert.ok(reads().every(({ method, path }) => method === 'GET' && path === statePath))
  assert.equal(writes().length, 2)
  assert.deepEqual(external, [])
  console.log('execution audit browser: scoped evidence, one read per entry, no polling, explicit writes and read retry passed')
} finally {
  await browser.close()
}
