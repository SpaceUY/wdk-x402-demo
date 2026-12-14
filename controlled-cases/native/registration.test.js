import { PolicyViolationError } from '@tetherto/wdk-policies'
import { X402ProtocolEvm } from '@space-uy/wdk-protocol-x402-evm/native'
import { recoverTypedDataAddress } from 'viem'

import { LABEL, allowPayments, createNativeCase } from './setup.js'

let nativeCase
afterEach(async () => { await nativeCase?.close() })

describe('registration', () => {
  it('gives each account the protocol bound to its own address', async () => {
    nativeCase = await createNativeCase({ policies: ({ sellerOrigin }) => [allowPayments(sellerOrigin)] })
    await nativeCase.registerProtocol(0)
    await nativeCase.registerProtocol(1)

    const accounts = [await nativeCase.getAccount(0), await nativeCase.getAccount(1)]
    for (const account of accounts) expect(account.getX402Protocol(LABEL)).toBeInstanceOf(X402ProtocolEvm)

    const addresses = await Promise.all(accounts.map((account) => account.getAddress()))
    expect(addresses[0]).not.toBe(addresses[1])

    const results = [await nativeCase.pay('registration-0', { index: 0 }), await nativeCase.pay('registration-1', { index: 1 })]
    expect(results.map(({ status }) => status)).toEqual(['settled', 'settled'])
    expect(results.map(({ payment }) => payment.payer)).toEqual(addresses)

    // Each signature was made by the account that asked for the payment, not by the other one.
    expect(nativeCase.signed).toHaveLength(2)
    const signers = await Promise.all(nativeCase.signed.map(({ typedData, signature }) => recoverTypedDataAddress({ ...typedData, signature })))
    expect(signers).toEqual(addresses)
  })

  it('rejects with PROTOCOL_UNAVAILABLE, before reserving, when the protocol is not registered', async () => {
    nativeCase = await createNativeCase()

    const result = await nativeCase.pay('unregistered-1')

    expect(result.status).toBe('rejected')
    expect(result.error.code).toBe('PROTOCOL_UNAVAILABLE')
    expect(result.error.cause).not.toBeInstanceOf(PolicyViolationError)
    expect(nativeCase.signed).toHaveLength(0)
    expect(nativeCase.entries()).toEqual([])
    expect(await nativeCase.reserved()).toBe(0n)
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })
})
