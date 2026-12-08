import { PolicyViolationError } from '@tetherto/wdk-policies'

import { allowPayments, createNativeCase } from './setup.js'

let nativeCase
afterEach(async () => { await nativeCase?.close() })

const expectPolicyDenied = (result, { policyId, ruleName, code }) => {
  expect(result.status).toBe('rejected')
  expect(result.error.code).toBe('POLICY_DENIED')
  expect(result.error.cause).toBeInstanceOf(PolicyViolationError)
  expect(result.error.cause).toMatchObject({ policyId, ruleName, code })
}

describe('with policies', () => {
  it('lets a payment through when both operations are allowed, and counts its signature once', async () => {
    nativeCase = await createNativeCase({ policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)] })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('allowed-1')

    expect(result.status).toBe('settled')
    expect(nativeCase.signed).toHaveLength(1)
    expect(nativeCase.paidRequests()).toHaveLength(1)
  })

  it('denies by origin in authorizePayment, before anything is reserved or signed', async () => {
    nativeCase = await createNativeCase({
      policies: ({ sellerOrigin }) => [{
        id: 'deny-origin',
        name: 'Deny the seller origin',
        scope: 'project',
        rules: [{
          name: 'deny-seller-origin',
          operation: 'authorizePayment',
          action: 'DENY',
          conditions: [({ args }) => args[0].intent.origin === sellerOrigin]
        }]
      }]
    })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('origin-1')

    expectPolicyDenied(result, { policyId: 'deny-origin', ruleName: 'deny-seller-origin', code: 'RULE_DENIED' })
    expect(nativeCase.signed).toHaveLength(0)
    expect(nativeCase.entries()).toEqual([])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
    expect(nativeCase.sellerRequests()).toBe(1) // only the first request that asked for the price
  })

  it('denies the signature after authorizePayment, releases the reservation and lets a new payment use the budget', async () => {
    let denySignatures = true
    nativeCase = await createNativeCase({
      policies: ({ sellerOrigin }) => {
        const [authorizePayment, signTypedData] = allowPayments(sellerOrigin).rules
        return [{
          id: 'deny-signature',
          name: 'Deny the signature while the flag is on',
          scope: 'project',
          rules: [
            authorizePayment,
            { name: 'deny-signature-while-flagged', operation: 'signTypedData', action: 'DENY', conditions: [() => denySignatures] },
            signTypedData
          ]
        }]
      }
    })
    await nativeCase.registerProtocol()

    const denied = await nativeCase.pay('signature-1')

    expectPolicyDenied(denied, { policyId: 'deny-signature', ruleName: 'deny-signature-while-flagged', code: 'RULE_DENIED' })
    expect(nativeCase.signed).toHaveLength(0)
    expect(nativeCase.paidRequests()).toHaveLength(0)
    expect(nativeCase.entries()).toEqual([
      expect.objectContaining({ paymentId: 'signature-1', status: 'rejected', evidence: expect.objectContaining({ kind: 'rejected_before_signing', code: 'POLICY_DENIED' }) })
    ])
    expect(await nativeCase.reserved()).toBe(0n)

    // The reservation was really released: the same budget pays a new paymentId.
    denySignatures = false
    const paid = await nativeCase.pay('signature-2')

    expect(paid.status).toBe('settled')
    expect(nativeCase.signed).toHaveLength(1)
    expect(await nativeCase.reserved()).toBe(0n)
  })

  it('denies by default when no rule addresses authorizePayment', async () => {
    nativeCase = await createNativeCase({
      policies: () => [{
        id: 'only-transfers',
        name: 'Rules for another operation',
        scope: 'project',
        rules: [{ name: 'allow-transfers', operation: 'transfer', action: 'ALLOW', conditions: [] }]
      }]
    })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('default-deny-1')

    expect(result.status).toBe('rejected')
    expect(result.error.code).toBe('POLICY_DENIED')
    expect(result.error.cause).toBeInstanceOf(PolicyViolationError)
    expect(result.error.cause.code).toBe('NO_APPLICABLE_RULE')
    expect(nativeCase.signed).toHaveLength(0)
    expect(nativeCase.entries()).toEqual([])
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })
})
