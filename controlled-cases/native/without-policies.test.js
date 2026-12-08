import { createNativeCase } from './setup.js'

let nativeCase
afterEach(async () => { await nativeCase?.close() })

describe('without policies', () => {
  it('keeps the daily budget of the module: two payments pass and the third is blocked before signing', async () => {
    nativeCase = await createNativeCase()
    await nativeCase.registerProtocol()

    const results = [await nativeCase.pay('limit-1'), await nativeCase.pay('limit-2'), await nativeCase.pay('limit-3')]

    expect(results.map(({ status }) => status)).toEqual(['settled', 'settled', 'rejected'])
    expect(results[2].error.code).toBe('DAILY_BUDGET_EXCEEDED')
    expect(nativeCase.signed).toHaveLength(2)
    expect(nativeCase.paidRequests()).toHaveLength(2)
  })

  it('keeps the list of origins of the module: an origin outside it is blocked before signing', async () => {
    nativeCase = await createNativeCase({ allowedOrigins: ['https://other.example'] })
    await nativeCase.registerProtocol()

    const result = await nativeCase.pay('origin-1')

    expect(result.status).toBe('rejected')
    expect(result.error.code).toBe('ORIGIN_NOT_ALLOWED')
    expect(nativeCase.signed).toHaveLength(0)
    expect(nativeCase.entries()).toEqual([])
    expect(nativeCase.paidRequests()).toHaveLength(0)
  })
})
