export interface SupportMessage {
  id: number
  sender: 'user' | 'admin'
  body: string
  createdAt: string
}
export interface SupportThread {
  userId: string
  publicId: string
  displayName: string
  lastId: number
  lastSender: SupportMessage['sender']
  preview: string
  updatedAt: string
}
type History = { messages: SupportMessage[]; hasMore: boolean }
type SendInput = { body: string; requestKey: string }

// Shared by the mini-program and the admin inbox. Each instance belongs to one account's conversation.
export class SupportConversation {
  messages: SupportMessage[] = []
  draft = ''
  ready = false
  refreshing = false
  loadingEarlier = false
  hasEarlier = false
  sending = false
  readError = ''
  sendError = ''
  private readThrough = 0
  private attempt?: SendInput

  constructor(private read: (query: string) => Promise<History>, private post: (input: SendInput) => Promise<{ message: SupportMessage }>) {}

  private merge(incoming: SupportMessage[]) {
    const known = new Set(this.messages.map(message => message.id))
    const fresh = incoming.filter(message => !known.has(message.id))
    if (fresh.length) this.messages = [...this.messages, ...fresh].sort((a, b) => a.id - b.id)
  }

  async refresh() {
    if (this.refreshing) return
    this.refreshing = true
    try {
      let next = true
      while (next) {
        const after = this.readThrough
        const page = await this.read(after ? '?after=' + after : '')
        this.merge(page.messages)
        if (!after) this.hasEarlier = page.hasMore
        if (page.messages.length) this.readThrough = page.messages[page.messages.length - 1].id
        next = Boolean(after && page.hasMore && this.readThrough > after)
      }
      this.ready = true
      this.readError = ''
    } catch (error) {
      this.readError = error instanceof Error ? error.message : '消息加载失败'
    } finally { this.refreshing = false }
  }

  async earlier() {
    if (this.loadingEarlier || !this.hasEarlier || !this.messages.length) return
    this.loadingEarlier = true
    try {
      const page = await this.read('?before=' + this.messages[0].id)
      this.merge(page.messages)
      this.hasEarlier = page.hasMore
      this.readError = ''
    } catch (error) {
      this.readError = error instanceof Error ? error.message : '历史消息加载失败'
    } finally { this.loadingEarlier = false }
  }

  async send() {
    const body = this.draft.trim()
    if (!body || this.sending) return false
    if (this.attempt?.body !== body) {
      this.attempt = { body, requestKey: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) }
    }
    this.sending = true
    this.sendError = ''
    try {
      const { message } = await this.post(this.attempt)
      this.merge([message])
      if (this.draft.trim() === body) this.draft = ''
      this.attempt = undefined
      return true
    } catch (error) {
      this.sendError = error instanceof Error ? error.message : '发送失败，请重试'
      return false
    } finally { this.sending = false }
  }
}

export function messageTime(value: string) {
  const d = new Date(value)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日 ${two(d.getHours())}:${two(d.getMinutes())}`
}
