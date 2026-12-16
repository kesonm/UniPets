import { api, toast } from './client'

export interface SubmissionResult {
  reviewStatus?: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'blocked'
}
type SavedStory = SubmissionResult & { id: string; hidden?: boolean }

export function showReviewResult(result: SubmissionResult, openProgress = false) {
  const status = result.reviewStatus
  if (!status || status === 'approved') return false
  const message = { pending: '已提交，等待审核', rejected: '审核未通过', blocked: '已被平台下架', withdrawn: '已撤回' }
  if (openProgress) {
    uni.redirectTo({
      url: '/pages/my-content/index?tab=reviews',
      complete: () => toast(message[status]),
    })
  } else {
    toast(message[status])
  }
  return true
}

// Stage text and attachments as one private draft. The final PUT submits a complete work once.
export async function saveCommunityStory(
  storyId: { value: string },
  payload: Record<string, unknown> & { publish: boolean },
  sync?: (id: string) => Promise<void>,
) {
  const url = '/h5/stories'
  const saved = await api<SavedStory>(
    url + (storyId.value ? '/' + encodeURIComponent(storyId.value) : ''),
    storyId.value ? 'PUT' : 'POST',
    sync ? { ...payload, publish: false } : payload,
  )
  if (!sync) return saved
  // Keep the draft id for retries if an upload fails.
  storyId.value = saved.id
  await sync(saved.id)
  return payload.publish ? api<SavedStory>(url + '/' + encodeURIComponent(saved.id), 'PUT', payload) : saved
}
