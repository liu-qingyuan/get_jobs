import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const sections = ['平台配置', '投递分析', '岗位审核', '执行审计']

if (process.argv.includes('--static')) {
  const html = await readFile(new URL('../out/offertoday.html', import.meta.url), 'utf8')
  const tabs = [...html.matchAll(/<button\b([^>]*\brole="tab"[^>]*)>([^<]+)<\/button>/g)]
  assert.deepEqual(tabs.map(([, , label]) => label), sections)
  assert.deepEqual(tabs.map(([, attributes]) => /\baria-selected="true"/.test(attributes)), [true, false, false, false])
  assert.match(html, /<h1\b[^>]*>OfferToday<\/h1>/)
  assert.match(html, /尚未核实 Chrome 附着状态/)
  assert.match(html, /附着现有 Chrome<\/button>/)
  console.log('OfferToday static export passed')
} else {
  const { OFFERTODAY_WORKSPACE, PLATFORM_SECTION_LABELS } = await import('../lib/platform-workspace.ts')
  assert.equal(OFFERTODAY_WORKSPACE?.href, '/offertoday')
  assert.equal(OFFERTODAY_WORKSPACE.channel, 'OFFERTODAY')
  assert.deepEqual(OFFERTODAY_WORKSPACE.sections.map(section => PLATFORM_SECTION_LABELS[section]), sections)

  const { projectExecutionAttempts, projectOfferTodayAnalysis } = await import('../lib/execution-audit.ts')
  const contactReceipt = {
    jobId: 'job-1', attemptId: 'attempt-1', conversationId: 'chat-1', messageId: 'contact-1',
    initialMessageSha256: 'approved-text', proof: 'fixture contact',
  }
  const cvReceipt = { ...contactReceipt, messageId: 'cv-1', resumeSha256: 'approved-cv', proof: 'fixture CV' }
  const delivered = {
    id: 'task-1', kind: 'APPLICATION', channel: 'OFFERTODAY', state: 'SUBMITTED',
    platformJobId: 'job-1', attemptId: 'attempt-1', claimedAttemptId: 'attempt-1', events: [],
    snapshot: { initialMessageSha256: 'approved-text', resume: { sha256: 'approved-cv' } },
    contactReceipt, cvReceipt,
  }
  const recorded = { ...delivered, id: 'task-2', attemptId: 'attempt-2', claimedAttemptId: 'attempt-2' }
  const { attemptId, claimedAttemptId, ...legacy } = recorded
  const pending = { ...delivered, id: 'task-3', state: 'UNKNOWN', attemptId: 'attempt-3', cvReceipt: undefined }
  const foreign = { ...recorded, id: 'task-4', channel: 'BOSS' }
  const snapshot = {
    candidates: { jobs: [{ channel: 'OFFERTODAY' }, { channel: 'BOSS' }] },
    tasks: [delivered, delivered, { ...delivered, id: 'task-5' }, recorded, pending, foreign,
      { ...legacy, id: 'legacy-task' }, { ...delivered, id: 'check-task', kind: 'CHECK' }],
  }
  assert.deepEqual(projectOfferTodayAnalysis(snapshot), { candidates: 1, tasks: 5, submitted: 2, delivered: 1 })
  assert.deepEqual(projectOfferTodayAnalysis({ candidates: { jobs: [] }, tasks: [] }), {
    candidates: 0, tasks: 0, submitted: 0, delivered: 0,
  })
  assert.throws(() => projectOfferTodayAnalysis({ tasks: [] }), /投递分析/)

  const receipts = task => projectExecutionAttempts({ tasks: [task] }, 'OFFERTODAY')[0].receipts
  assert.deepEqual(receipts(delivered), { contact: contactReceipt, cv: cvReceipt })
  assert.deepEqual(receipts({ ...delivered, cvReceipt: undefined }), { contact: contactReceipt, cv: undefined })
  for (const mismatch of [
    { jobId: 'other-job' }, { attemptId: 'other-attempt' }, { conversationId: 'other-chat' },
    { resumeSha256: 'other-file' }, { messageId: contactReceipt.messageId },
  ]) {
    const task = { ...delivered, cvReceipt: { ...cvReceipt, ...mismatch } }
    assert.deepEqual(receipts(task), { contact: contactReceipt, cv: undefined })
    assert.deepEqual(projectOfferTodayAnalysis({ ...snapshot, tasks: [task] }), {
      candidates: 1, tasks: 1, submitted: 1, delivered: 0,
    })
  }
  for (const field of ['conversationId', 'messageId']) {
    const task = { ...delivered, contactReceipt: { ...contactReceipt, [field]: '' } }
    assert.deepEqual(receipts(task), { contact: undefined, cv: undefined })
  }
  const policyTask = { ...delivered, packageId: 'package', outboundClaim: 'contact-claim', cvClaim: 'cv-claim',
    observedExecutionContext: { conversationId: 'other-chat' } }
  assert.deepEqual(receipts(policyTask), { contact: undefined, cv: undefined })
  console.log('OfferToday descriptor, analysis and receipt contracts passed')
}
