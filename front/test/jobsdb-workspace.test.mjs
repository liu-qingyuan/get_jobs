import assert from 'node:assert/strict'
import { projectJobsDbAnalysis, projectJobsDbDelivery, projectJobsDbLedger } from '../lib/jobsdb-workspace.ts'

const accepted = {
  id: 'task-1', attemptId: 'exact-id', kind: 'APPLICATION', channel: 'JOBSDB', state: 'SUBMITTED', jobId: '701',
  snapshot: { resume: { sha256: 'approved-cv' } },
  receipt: {
    application: { jobId: '701', attemptId: 'exact-id', applicationId: 'accepted-1' },
    receivedAttachment: { jobId: '701', attemptId: 'exact-id', applicationId: 'accepted-1', sha256: 'approved-cv', receiptId: 'cv-1' },
  },
  deliveryOutcome: { messageSent: 'not applicable', cvActuallyReceived: 'confirmed with evidence', attemptDisposition: 'claimed' },
}
const unknown = { ...accepted, id: 'task-2', attemptId: 'unknown-id', state: 'UNKNOWN', deliveryOutcome: { attemptDisposition: 'claimed', cvActuallyReceived: 'unknown' } }
const unbound = { ...accepted, id: 'task-3', attemptId: 'other-attempt' }
const ledgerRow = { id: '701', status: 'SUBMITTED', updated_at: '2026-01-01', provenance: 'workbench', attemptId: 'exact-id' }
const original = { ...ledgerRow, attemptId: undefined, provenance: 'ORIGINAL_LEDGER' }
const direct = { ...original, id: '702', provenance: 'DIRECT_FROZEN_CLI' }
const legacy = { id: 'legacy-bridge', attemptId: 'legacy-id', status: 'SUBMITTED', jobId: '703' }

const state = {
  candidates: { jobs: [{ channel: 'JOBSDB' }, { channel: 'JOBSDB' }, { channel: 'BOSS' }] },
  tasks: [accepted, accepted, unknown, unbound, { ...accepted, id: 'non-app', kind: 'CHECK' }, { ...accepted, id: 'boss', channel: 'BOSS' }],
  jobsdbAttempts: [legacy, { ...legacy, id: 'legacy-dup', attemptId: accepted.attemptId }],
  platforms: { jobsdbHistory: [ledgerRow, original, direct] },
}

const counts = { candidates: 2, tasks: 3, submissions: 3, deliveries: 1 }
assert.deepEqual(projectJobsDbAnalysis(state), counts)
assert.deepEqual(projectJobsDbAnalysis({ ...state, platforms: { jobsdbError: 'ledger down' } }), counts)
assert.equal(projectJobsDbAnalysis({ ...state, jobsdbAttempts: [legacy, { ...legacy, attemptId: undefined }] }).submissions, 4)
assert.deepEqual(projectJobsDbAnalysis({ candidates: { jobs: [] }, tasks: [], jobsdbAttempts: [] }), {
  candidates: 0, tasks: 0, submissions: 0, deliveries: 0,
})
assert.throws(() => projectJobsDbAnalysis({ tasks: [] }), /不可用/)
assert.deepEqual(projectJobsDbDelivery(accepted), { acceptance: 'SUBMITTED', cv: 'confirmed with evidence', placeholder: 'claimed' })
assert.deepEqual(projectJobsDbDelivery(unknown), { acceptance: 'UNKNOWN', cv: 'unknown', placeholder: 'claimed' })
assert.equal(projectJobsDbDelivery({ ...accepted, receipt: undefined }).cv, 'unknown')
assert.equal(projectJobsDbDelivery({ ...accepted, snapshot: { resume: { sha256: 'different-cv' } } }).cv, 'unknown')
assert.equal(projectJobsDbDelivery({ ...accepted, deliveryOutcome: { cvActuallyReceived: 'not attempted', attemptDisposition: 'blocked' } }).cv, 'not attempted')

const ledger = [ledgerRow, original, direct,
  ...['', ' ', ' exact-id', 'EXACT-ID', 'foreign-id', 'task-id-only'].map(attemptId => ({ ...ledgerRow, attemptId })),
  { ...ledgerRow, id: 'other-job-id', attemptId: 'legacy-id' },
  ...Array.from({ length: 100 }, (_, index) => ({ ...original, id: `old-${index}` })),
]
const history = projectJobsDbLedger({ ...state, tasks: [...state.tasks,
  { ...accepted, attemptId: 'foreign-id', channel: 'BOSS' }, { ...accepted, id: 'task-id-only', attemptId: undefined },
  { ...accepted, attemptId: ' ' }, { ...accepted, attemptId: '' },
], platforms: { jobsdbHistory: ledger } })
assert.equal(history.length, 100)
assert.equal(history.at(-1).row, ledger[99])
assert.deepEqual(history.flatMap(({ row, linkedAttemptId }) => linkedAttemptId ? [[row.id, linkedAttemptId]] : []), [
  ['701', 'exact-id'], ['other-job-id', 'legacy-id'],
])
assert.equal(history[1].row, original)
assert.equal(history[2].row, direct)
assert.equal(projectJobsDbLedger({ ...state, tasks: null, jobsdbAttempts: null })[0].linkedAttemptId, undefined)
assert.throws(() => projectJobsDbLedger({ ...state, platforms: { jobsdbError: 'ledger down' } }), /ledger down/)
assert.throws(() => projectJobsDbLedger({ ...state, platforms: { jobsdbHistory: [null] } }), /不可用/)
console.log('jobsdb-workspace model: ADR 0004 evidence, scope, counts, recent ledger and exact attempt linkage passed')
