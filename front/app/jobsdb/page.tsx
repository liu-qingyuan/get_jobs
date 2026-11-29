'use client'

import { useEffect, useRef, useState } from 'react'
import { BiBriefcase } from 'react-icons/bi'
import ExecutionAudit from '@/app/components/ExecutionAudit'
import PageHeader from '@/app/components/PageHeader'
import PlatformWorkspace from '@/app/components/PlatformWorkspace'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { projectJobsDbAnalysis } from '@/lib/jobsdb-workspace'
import { JOBSDB_WORKSPACE } from '@/lib/platform-workspace'
import { workbenchGet, workbenchJson, type WorkbenchState } from '@/lib/workbench'

const LOGIN = '/jobsdb/login'
const LOGIN_LABELS = {
  IDLE: '尚未核验会话',
  OPENING: '正在打开可见浏览器',
  WAITING_FOR_USER: '请在可见浏览器中完成登录',
  CONNECTED: '上次观察已核实登录',
  UNVERIFIED: '登录窗口已结束，会话待核实',
  FAILED: '登录窗口运行失败，请检查本机 CLI 后重试',
  PROFILE_IN_USE: '独立 profile 正在使用，请等待占用者退出',
} as const

interface LoginStatus {
  cliConfigured: boolean
  profileStatus: string
  profileReason: string
  loginStatus: keyof typeof LOGIN_LABELS
  windowSeconds: number
}

function pendingLogin(status?: LoginStatus) {
  return status?.loginStatus === 'OPENING' || status?.loginStatus === 'WAITING_FOR_USER'
}

export default function JobsDbPage() {
  const [status, setStatus] = useState<LoginStatus>()
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const statusRead = useRef(0)
  const pending = pendingLogin(status)

  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      const request = ++statusRead.current
      try {
        const next = await workbenchGet<LoginStatus>(LOGIN)
        if (active && request === statusRead.current) setStatus(next)
      } catch (error) {
        if (active && request === statusRead.current) setError(error instanceof Error ? error.message : 'JobsDB 登录状态不可用')
      }
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!pending) return
    let active = true
    const deadline = Date.now() + ((status?.windowSeconds ?? 120) + 40) * 1000
    let timer: ReturnType<typeof setTimeout>
    async function observe() {
      const request = ++statusRead.current
      try {
        const next = await workbenchGet<LoginStatus>(LOGIN)
        if (!active) return
        const current = request === statusRead.current
        if (current) {
          setStatus(next)
          setError('')
        }
        if ((!current || pendingLogin(next)) && Date.now() < deadline) timer = setTimeout(observe, 1500)
      } catch (error) {
        if (active && request === statusRead.current) setError(error instanceof Error ? error.message : 'JobsDB 登录状态不可用')
      }
    }
    timer = setTimeout(observe, 1500)
    return () => { active = false; clearTimeout(timer) }
  }, [pending, status?.windowSeconds])

  async function loadLogin(open: boolean) {
    const request = ++statusRead.current
    setWorking(true)
    setError('')
    try {
      const next = await (open ? workbenchJson<LoginStatus>(LOGIN, 'POST') : workbenchGet<LoginStatus>(LOGIN))
      if (request === statusRead.current) setStatus(next)
    } catch (error) {
      if (request === statusRead.current) setError(error instanceof Error ? error.message : 'JobsDB 登录请求失败')
    } finally {
      setWorking(false)
    }
  }

  return <div className="space-y-6">
    <PlatformWorkspace platform={JOBSDB_WORKSPACE} executionAudit={ExecutionAudit} analysis={<JobsDbAnalysis />}
      header={<PageHeader icon={<BiBriefcase />} title="JobsDB" subtitle="香港招聘平台" accentBgClass="bg-teal-500" iconClass="text-white"
        actions={status && <span className="text-sm text-muted-foreground">{LOGIN_LABELS[status.loginStatus]}</span>} />}>
      <Card>
        <CardHeader><h2 className="text-lg font-semibold">CLI 与独立 profile</h2></CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="font-medium">CLI</dt><dd>{status ? (status.cliConfigured ? '已配置' : '未配置') : '待查询'}</dd>
            <dt className="font-medium">Profile</dt><dd>{status?.profileStatus === 'CHECK_AT_READ' && '已存在。'}{status?.profileReason ?? '待查询'}</dd>
          </dl>
          <p className="text-sm text-muted-foreground">点击后，在本机浏览器选择 Sign in 并完成登录。可见窗口最长等待 {status?.windowSeconds ?? 120} 秒。</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void loadLogin(true)} disabled={working || pending || !status?.cliConfigured}>打开 JobsDB 登录</Button>
            <Button type="button" variant="outline" onClick={() => void loadLogin(false)} disabled={working}>刷新登录状态</Button>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">使用终端确认登录</summary>
            <p className="mt-2 text-muted-foreground">在项目目录运行命令，在浏览器完成登录后回到终端按 Enter 保存。</p>
            <code className="mt-2 block break-all rounded-md bg-muted p-2 text-xs">bash gradlew jobsdb --console=plain --args=&apos;login&apos;</code>
          </details>
        </CardContent>
      </Card>
    </PlatformWorkspace>
  </div>
}

type Analysis = ReturnType<typeof projectJobsDbAnalysis>
const METRICS: ReadonlyArray<{ key: keyof Analysis; label: string; detail: string }> = [
  { key: 'candidates', label: '候选', detail: 'JobsDB 候选岗位' },
  { key: 'tasks', label: '任务', detail: '按申请任务 ID 计数' },
  { key: 'submissions', label: '已记录提交', detail: '工作台记录的申请受理，按尝试计数' },
  { key: 'deliveries', label: '已核实送达', detail: '核准附件有本岗、本次申请的实收凭据' },
]

function JobsDbAnalysis() {
  const [version, setVersion] = useState(0)
  const [analysis, setAnalysis] = useState<Analysis>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      try {
        const snapshot = await workbenchGet<Pick<WorkbenchState, 'candidates' | 'tasks' | 'jobsdbAttempts'>>('/state?refreshMatching=false')
        if (active) setAnalysis(projectJobsDbAnalysis(snapshot))
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : 'JobsDB 投递分析不可用')
      }
    })
    return () => { active = false }
  }, [version])

  function reload() {
    setAnalysis(undefined)
    setError('')
    setVersion(value => value + 1)
  }

  return <Card>
    <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
      <h2 className="text-lg font-semibold">JobsDB 投递分析</h2>
      {(analysis || error) && <Button type="button" variant="outline" size="sm" onClick={reload}>{error ? '重试' : '刷新'}</Button>}
    </CardHeader>
    <CardContent>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!analysis && !error && <p role="status" className="text-sm text-muted-foreground">正在读取投递分析…</p>}
      {analysis && <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="投递分析指标">
        {METRICS.map(({ key, label, detail }) => <div key={key} className="rounded-lg border p-4">
          <dt className="font-medium">{label}</dt><dd className="mt-1 text-3xl font-semibold tabular-nums">{analysis[key]}</dd>
          <dd className="mt-1 text-sm text-muted-foreground">{detail}</dd>
        </div>)}
      </dl>}
      <p className="mt-4 text-sm text-muted-foreground">原生占位用于防重。可在执行审计中查看占位与原始账本记录。</p>
    </CardContent>
  </Card>
}
