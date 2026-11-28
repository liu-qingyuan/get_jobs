'use client'

import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import ReviewCards from '@/app/workbench/ReviewCards'
import { useReviewCards } from '@/app/workbench/useReviewCards'
import { reviewChannelLabel, type ReviewFilter } from '@/lib/review-cards'
import { DEFAULT_PLATFORM_SECTION, PLATFORM_SECTION_LABELS, type PlatformDescriptor } from '@/lib/platform-workspace'
import type { ExecutionAuditProps } from './ExecutionAudit'

interface PlatformWorkspaceProps {
  platform: PlatformDescriptor
  header: ReactNode
  children: ReactNode
  analysis: ReactNode
  executionAudit: ComponentType<ExecutionAuditProps>
}

export default function PlatformWorkspace({ platform, header, children, analysis, executionAudit: Audit }: PlatformWorkspaceProps) {
  const { channel, sections } = platform
  const panels = {
    config: children,
    analysis,
    review: <PlatformReview channel={channel} />,
    audit: <Audit channel={channel} />,
  }

  return <>
    {header}
    <Tabs defaultValue={DEFAULT_PLATFORM_SECTION} className="w-full">
      <TabsList aria-label={`${reviewChannelLabel(channel)} 工作台`} className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4">
        {sections.map(section => <TabsTrigger key={section} value={section}>{PLATFORM_SECTION_LABELS[section]}</TabsTrigger>)}
      </TabsList>
      {sections.map(section => <TabsContent key={section} value={section} className="mt-6 space-y-6">
        {panels[section]}
      </TabsContent>)}
    </Tabs>
  </>
}

function PlatformReview({ channel }: Pick<PlatformDescriptor, 'channel'>) {
  const { cards, loading, error, loadCards } = useReviewCards()
  const [filter, setFilter] = useState<ReviewFilter>('ALL')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    void loadCards(channel)
  }, [channel, loadCards])

  return <ReviewCards
    cards={cards}
    loading={loading}
    error={error}
    channel={channel}
    filter={filter}
    selectedId={selectedId}
    onFilter={setFilter}
    onSelect={setSelectedId}
    onRefresh={() => void loadCards(channel)}
  />
}
