'use client'

import { useEffect, useState } from 'react'
import { BiBriefcase } from 'react-icons/bi'
import ExecutionAudit from '@/app/components/ExecutionAudit'
import PageHeader from '@/app/components/PageHeader'
import PlatformWorkspace from '@/app/components/PlatformWorkspace'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { projectOfferTodayAnalysis } from '@/lib/execution-audit'
import { OFFERTODAY_WORKSPACE } from '@/lib/platform-workspace'
import { connectOfferToday, workbenchGet, type WorkbenchState } from '@/lib/workbench'

type Attachment = { status: 'unchecked' | 'attaching' | 'attached' } | { status: 'error'; message: string }

export default function OfferTodayPage() {
  const [attachment, setAttachment] = useState<Attachment>({ status: 'unchecked' })

  async function attachChrome() {
    if (attachment.status === 'attaching') return
    setAttachment({ status: 'attaching' })
    try {
      await connectOfferToday()
      setAttachment({ status: 'attached' })
    } catch (error) {
      setAttachment({ status: 'error', message: error instanceof Error ? error.message : 'OfferToday 附着失败，请重试。' })
    }
  }

  return <div className="space-y-6">
    <PlatformWorkspace
      platform={OFFERTODAY_WORKSPACE}
      header={<PageHeader icon={<BiBriefcase />} title="OfferToday" />}
      analysis={<OfferTodayAnalysis />}
      executionAudit={ExecutionAudit}
    >
      <Card>
        <CardHeader><h2 className="text-lg font-semibold">Chrome 连接状态</h2></CardHeader>
        <CardContent className="space-y-3">
          {attachment.status === 'error'
            ? <p role="alert" className="text-sm text-destructive">{attachment.message}</p>
            : <p role="status" className="text-sm text-muted-foreground">
                {attachment.status === 'attached' ? 'Chrome 附着步骤已完成。平台登录会话和投递能力仍待核实。'
                  : attachment.status === 'attaching' ? '正在附着，请在 Chrome 扩展中完成授权。'
                    : '尚未核实 Chrome 附着状态。'}
              </p>}
          <Button type="button" variant="outline" disabled={attachment.status === 'attaching'} onClick={attachChrome}>
            附着现有 Chrome
          </Button>
        </CardContent>
      </Card>
    </PlatformWorkspace>
  </div>
}

type Analysis = ReturnType<typeof projectOfferTodayAnalysis>
const metricLabels = {
  candidates: '候选数', tasks: '任务数', submitted: '已记录提交数', delivered: '已核实送达数',
} satisfies Record<keyof Analysis, string>
type AnalysisRead = { status: 'loading' } | { status: 'ready'; counts: Analysis } | { status: 'error'; message: string }

function OfferTodayAnalysis() {
  const [read, setRead] = useState<AnalysisRead>({ status: 'loading' })

  useEffect(() => {
    let active = true
    queueMicrotask(async () => {
      if (!active) return
      try {
        const state = await workbenchGet<Pick<WorkbenchState, 'candidates' | 'tasks'>>('/state?refreshMatching=false')
        if (active) setRead({ status: 'ready', counts: projectOfferTodayAnalysis(state) })
      } catch (error) {
        if (active) setRead({ status: 'error', message: error instanceof Error ? error.message : 'OfferToday 投递分析读取失败。' })
      }
    })
    return () => { active = false }
  }, [])

  if (read.status === 'loading') return <p role="status" className="text-sm text-muted-foreground">正在读取投递分析…</p>
  if (read.status === 'error') return <p role="alert" className="text-sm text-destructive">{read.message}</p>

  return <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
    {(Object.keys(metricLabels) as (keyof Analysis)[]).map(metric => <Card key={metric} className="space-y-2 p-4 sm:p-6">
      <dt className="text-sm text-muted-foreground">{metricLabels[metric]}</dt>
      <dd className="text-3xl font-semibold tabular-nums">{read.counts[metric]}</dd>
    </Card>)}
  </dl>
}
