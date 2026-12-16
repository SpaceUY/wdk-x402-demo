import { PolicyViolationError } from '@tetherto/wdk-policies'
import { recoverTypedDataAddress } from 'viem'

import { allowPayments, createNativeCase } from './setup.js'

let nativeCase
afterEach(async () => { await nativeCase?.close() })

const expectPolicyDenied = (result, { policyId, ruleName }) => {
  expect(result.status).toBe('rejected')
  expect(result.error.code).toBe('POLICY_DENIED')
  expect(result.error.cause).toBeInstanceOf(PolicyViolationError)
  expect(result.error.cause).toMatchObject({ policyId, ruleName, code: 'RULE_DENIED' })
}

describe('a deployed Safe on Core, with policies', () => {
  it('pays twice from the Safe and blocks the third payment by the daily cap before the owner\'s signer', async () => {
    nativeCase = await createNativeCase({ safe: true, policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)] })
    await nativeCase.registerProtocol()

    const first = await nativeCase.pay('safe-cap-1')
    const second = await nativeCase.pay('safe-cap-2')
    const callsBeforeThird = nativeCase.ownerSignerCalls()
    const third = await nativeCase.pay('safe-cap-3')

    expect([first.status, second.status]).toEqual(['settled', 'settled'])
    expect(third.status).toBe('rejected')
    expect(third.error.code).toBe('DAILY_BUDGET_EXCEEDED')
    expect(callsBeforeThird).toBe(2)
    expect(nativeCase.ownerSignerCalls()).toBe(2)
    expect(nativeCase.paidRequests()).toHaveLength(2)
    expect(nativeCase.entries().map(({ paymentId, status }) => [paymentId, status])).toEqual([['safe-cap-1', 'settled'], ['safe-cap-2', 'settled']])
  })

  it('signs as the Safe: the authorization is from the Safe and the signature is not the Safe\'s own key', async () => {
    nativeCase = await createNativeCase({ safe: true, policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)] })
    await nativeCase.registerProtocol()

    await nativeCase.pay('safe-from-1')

    const [{ typedData, signature }] = nativeCase.signed
    const safe = await (await nativeCase.getAccount(0)).getAddress()
    expect(typedData.message.from).toBe(safe)
    expect((signature.length - 2) / 2).toBe(65)
    // ecrecover gives the owner, never the Safe: only ERC-1271 accepts it.
    expect((await recoverTypedDataAddress({ ...typedData, signature })).toLowerCase()).not.toBe(safe.toLowerCase())
  })

  it('denies by origin in authorizePayment: zero calls to the owner\'s signer and nothing reserved', async () => {
    nativeCase = await createNativeCase({
      safe: true,
      policies: ({ sellerOrigin }) => [{
        id: 'deny-origin',
        name: 'Deny the seller origin',
        scope: 'project',
        rules: [{ name: 'deny-seller-origin', operation: 'authorizePayment', action: 'DENY', conditions: [({ args }) => args[0].intent.origin === sellerOrigin] }]
      }]
    })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('safe-origin-1')

    expectPolicyDenied(result, { policyId: 'deny-origin', ruleName: 'deny-seller-origin' })
    expect(nativeCase.ownerSignerCalls()).toBe(0)
    expect(nativeCase.entries()).toEqual([])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })

  it('denies the signature: zero calls to the owner\'s signer and the reservation is released', async () => {
    nativeCase = await createNativeCase({
      safe: true,
      policies: ({ sellerOrigin }) => {
        const [authorizePayment] = allowPayments(sellerOrigin).rules
        return [{
          id: 'deny-signature',
          name: 'Deny every signature',
          scope: 'project',
          rules: [authorizePayment, { name: 'deny-all-signatures', operation: 'signTypedData', action: 'DENY', conditions: [] }]
        }]
      }
    })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('safe-signature-1')

    expectPolicyDenied(result, { policyId: 'deny-signature', ruleName: 'deny-all-signatures' })
    expect(nativeCase.ownerSignerCalls()).toBe(0)
    expect(nativeCase.entries()).toEqual([
      expect.objectContaining({ paymentId: 'safe-signature-1', status: 'rejected', evidence: expect.objectContaining({ kind: 'rejected_before_signing', code: 'POLICY_DENIED' }) })
    ])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })

  it('rejects a price above maxPerPayment: zero calls to the owner\'s signer and nothing reserved', async () => {
    nativeCase = await createNativeCase({ safe: true, priceUnits: '20001', policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)] })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('safe-limit-1')

    expect(result.status).toBe('rejected')
    expect(result.error.code).toBe('AMOUNT_ABOVE_LIMIT')
    expect(nativeCase.ownerSignerCalls()).toBe(0)
    expect(nativeCase.entries()).toEqual([])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })

  it('reads the Safe\'s balance, not the owner\'s: an unfunded Safe is rejected with zero calls to the owner\'s signer', async () => {
    // Every other address, the owner too, has enough: only the Safe is short of the price of 20000.
    const unfunded = []
    nativeCase = await createNativeCase({
      safe: true,
      balanceOf: (holder) => unfunded.includes(holder) ? 19_999n : 10n ** 9n,
      policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)]
    })
    unfunded.push((await (await nativeCase.getAccount(0)).getAddress()).toLowerCase())
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('safe-balance-1')

    expect(result.status).toBe('rejected')
    expect(result.error.code).toBe('NO_FUNDED_NETWORK')
    expect(nativeCase.ownerSignerCalls()).toBe(0)
    expect(nativeCase.entries()).toEqual([])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })
})
