'use client'

import { useState } from 'react'
import { BiLogIn } from 'react-icons/bi'
import { Button } from '@/components/ui/button'
import { apiUrl } from '@/lib/api'

export default function PlatformLoginButton({ platform, label, checking, disabled }: {
  platform: 'boss' | 'liepin' | '51job' | 'zhilian'
  label: string
  checking: boolean
  disabled: boolean
}) {
  const [opening, setOpening] = useState(false)
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null)

  async function openLogin() {
    if (platform === 'boss' && !window.confirm('打开本项目的招聘浏览器供你手动登录。是否继续？')) return
    setOpening(true)
    setFeedback(null)
    try {
      const response = await fetch(apiUrl(`/api/${platform}/login`), { method: 'POST' })
      const data = await response.json().catch(() => ({}))
      const success = response.ok && data.success === true
      let message = data.message || '未能打开登录页，请检查浏览器和后端后重试。'
      if (response.status === 409 && data.reason === 'PROFILE_IN_USE') {
        const owner = Number.isSafeInteger(data.ownerPid) && data.ownerPid > 0 ? `PID ${data.ownerPid}` : '所有者未知'
        message += `（${owner}）`
      }
      setFeedback({ success, message })
    } catch {
      setFeedback({ success: false, message: '无法连接后端，尚未打开登录页。' })
    } finally {
      setOpening(false)
    }
  }

  return (
    <div className="max-w-56">
      <Button size="sm" onClick={openLogin} disabled={opening || disabled} className="rounded-full px-4 shadow">
        <BiLogIn className="mr-1" /> {opening ? '正在打开登录页…' : `打开 ${label} 登录浏览器`}
      </Button>
      <p role="status" className="mt-1 text-xs text-muted-foreground">
        {checking && !feedback ? '检查登录中…' : '待登录'}
      </p>
      {feedback && (
        <p role={feedback.success ? 'status' : 'alert'} className={feedback.success ? 'text-xs text-muted-foreground' : 'text-xs text-red-700 dark:text-red-400'}>
          {feedback.message}
        </p>
      )}
    </div>
  )
}
