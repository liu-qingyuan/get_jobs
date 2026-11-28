import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { reviewChannelLabel } from '@/lib/review-cards'
import type { PlatformDescriptor } from '@/lib/platform-workspace'

/** Mounted when the audit tab opens. The channel scopes all audit data and actions. */
export interface ExecutionAuditProps {
  readonly channel: PlatformDescriptor['channel']
}

export default function ExecutionAudit({ channel }: ExecutionAuditProps) {
  return <Card>
    <CardHeader><CardTitle>执行尝试</CardTitle></CardHeader>
    <CardContent>
      <p className="text-sm text-muted-foreground">{reviewChannelLabel(channel)} 执行审计尚未接入</p>
    </CardContent>
  </Card>
}
