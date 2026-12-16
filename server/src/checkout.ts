import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { HttpError } from './errors.js'

// Only passed internally. Never derive this value from an HTTP request.
export type PaymentPhase = {
  verifiedCents: 'quote' | number
  checkStore: (storeNumber: string | null) => void
}
export function requirePayment(cents: number, phase?: PaymentPhase) {
  if (phase?.verifiedCents === 'quote') return
  if (phase && (cents <= 0 || cents !== phase.verifiedCents)) throw new HttpError(409, '金额有变化，请重新确认')
  if (!phase && cents > 0) throw new HttpError(402, '请在小程序中完成微信支付后再提交')
}

export async function queueRefund(conn: PoolConnection, kind: 'activity' | 'cart', id: string, userId: string) {
  const [[receipt]] = await conn.execute<RowDataPacket[]>(
    'SELECT trade_no FROM h5_wechat_receipts WHERE kind=? AND business_id=? AND user_id=? AND refund_state IS NULL FOR UPDATE',
    [kind, id, userId],
  )
  if (!receipt) return false // Free, points, and historical offline records have no WeChat charge.
  await conn.execute(
    "UPDATE h5_wechat_receipts SET refund_state='requested',check_after=UTC_TIMESTAMP(3) WHERE trade_no=?",
    [receipt.trade_no],
  )
  return true
}
