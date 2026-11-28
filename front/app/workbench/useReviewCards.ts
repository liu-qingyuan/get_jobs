'use client'

import { useCallback, useRef, useState } from 'react'
import type { JobReviewCard } from '@/lib/review-cards'
import { workbenchGet } from '@/lib/workbench'

/** Read the list and its detail in one request, independently of workbench state. */
export function useReviewCards() {
  const [cards, setCards] = useState<JobReviewCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const request = useRef(0)

  const loadCards = useCallback(async (channel: string) => {
    const sequence = ++request.current
    setLoading(true)
    setError('')
    try {
      const query = channel ? `?channel=${encodeURIComponent(channel)}` : ''
      const response = await workbenchGet<{ cards: JobReviewCard[] }>(`/review-cards${query}`)
      if (sequence === request.current) setCards(Array.isArray(response.cards) ? response.cards : [])
    } catch (error) {
      if (sequence === request.current) setError(error instanceof Error ? error.message : '操作失败，请稍后重试。')
    } finally {
      if (sequence === request.current) setLoading(false)
    }
  }, [])

  return { cards, loading, error, loadCards }
}
