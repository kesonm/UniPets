import { api, user } from './client'

type Payment = { timeStamp: string; nonceStr: string; package: string; signType: 'RSA'; paySign: string }
type Reply<T> =
  | { state: 'ready'; trade: string; payment: Payment }
  | { state: 'success'; result: T }
  | { state: 'refund'; refund: string }
  | { state: 'closed' | 'pending' | 'cancelled' }

let paying = false
export class CancelledOrderError extends Error {}

function openCashier(payment: Payment) {
  return new Promise<'completed' | 'cancelled' | 'failed'>((resolve) => {
    uni.requestPayment({
      provider: 'wxpay',
      ...payment,
      success: () => resolve('completed'),
      fail: (error) => resolve(/cancel/i.test(error.errMsg) ? 'cancelled' : 'failed'),
    })
  })
}

export async function payOnce<T>(
  kind: 'activity' | 'course' | 'cart',
  amount: number,
  input: Record<string, unknown>,
  targetId?: string,
): Promise<T> {
  if (paying) throw new Error('正在确认付款，请勿重复操作')
  const uid = user.value?.id
  if (!uid) throw new Error('请先微信登录')
  const checkOwner = () => {
    if (user.value?.id !== uid) throw new Error('账号已切换，请重新进入页面')
  }
  paying = true
  try {
    const prepared = await api<Reply<T>>('/h5/payments/prepare', 'POST', { kind, amount, input, targetId })
    checkOwner()
    if (prepared.state === 'success') return prepared.result
    if (prepared.state === 'cancelled') throw new CancelledOrderError('原订单已取消，如需重新购买请再次结算')
    if (prepared.state === 'refund') throw new Error('上次付款未完成交付，款项将原路退回')
    if (prepared.state !== 'ready') throw new Error('上次支付仍在核对，请稍后查看记录')
    // Only open the cashier once. A client callback is never a payment receipt.
    const outcome = await openCashier(prepared.payment)
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 900 * attempt))
      checkOwner()
      const result = await api<Reply<T>>('/h5/payments/confirm', 'POST', {
        trade: prepared.trade,
        cancel: outcome !== 'completed',
      }).catch(() => null)
      checkOwner()
      if (result?.state === 'success') return result.result
      if (result?.state === 'refund') {
        throw new Error(result.refund === 'exception' ? '退款异常，请联系客服' : '本次提交未完成，款项将原路退回')
      }
      if (result?.state === 'closed') {
        throw new Error(outcome === 'cancelled' ? '已取消支付' : '支付未完成，请重新确认')
      }
    }
    throw new Error('支付结果核对中，请稍后查看记录，勿重复付款')
  } finally {
    paying = false
  }
}
