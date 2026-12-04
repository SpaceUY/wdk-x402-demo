import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from '@x402/core/http'

import { loadConfig } from './config.js'
import { createSimulatedFacilitator } from './simulated-facilitator.js'
import { createSellerServer } from './server.js'

const PAY_TO = '0x2222222222222222222222222222222222222222'
const PAYER = '0x1111111111111111111111111111111111111111'
const USDC_BASE_SEPOLIA = '0x036CbD53842c5426634e7929541eC2318f3dCF7e'
const SIGNATURE = `0x${'ab'.repeat(65)}`

const openServers = []

async function start (overrides = {}) {
  const config = loadConfig({ PAY_TO, MODE: 'simulated', ...overrides })
  const facilitator = createSimulatedFacilitator(config)
  const server = await createSellerServer(config, facilitator)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  openServers.push(server)
  return { url: `http://127.0.0.1:${server.address().port}/report`, facilitator }
}

afterEach(async () => {
  await Promise.all(openServers.splice(0).map((server) => new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  })))
})

async function readAccepted (url) {
  const response = await fetch(url)
  return decodePaymentRequiredHeader(response.headers.get('PAYMENT-REQUIRED')).accepts[0]
}

// A buyer-side payload built with the SDK encoder, without going through the module.
function payment (accepted, authorization = {}) {
  const now = Math.floor(Date.now() / 1000)
  return encodePaymentSignatureHeader({
    x402Version: 2,
    accepted,
    payload: {
      authorization: {
        from: PAYER,
        to: PAY_TO,
        value: '20000',
        validAfter: '0',
        validBefore: String(now + 300),
        nonce: `0x${'01'.repeat(32)}`,
        ...authorization
      },
      signature: SIGNATURE
    }
  })
}

const pay = async (url, accepted, authorization) => fetch(url, { headers: { 'PAYMENT-SIGNATURE': payment(accepted, authorization) } })

describe('GET /report without payment', () => {
  it('answers 402 with the exact offer', async () => {
    const { url } = await start()

    const response = await fetch(url)
    const offer = decodePaymentRequiredHeader(response.headers.get('PAYMENT-REQUIRED'))

    expect(response.status).toBe(402)
    expect(offer.x402Version).toBe(2)
    expect(offer.accepts).toEqual([{
      scheme: 'exact',
      network: 'eip155:84532',
      asset: USDC_BASE_SEPOLIA,
      amount: '20000',
      payTo: PAY_TO,
      maxTimeoutSeconds: 300,
      extra: { name: 'USDC', version: '2' }
    }])
  })

  it('takes the price from the config', async () => {
    const { url } = await start({ PRICE_UNITS: '50000' })

    expect((await readAccepted(url)).amount).toBe('50000')
  })
})

describe('GET /report with a valid payment (simulated facilitator)', () => {
  it('answers 200 with the report and the receipt, and settles once', async () => {
    const { url, facilitator } = await start()

    const response = await pay(url, await readAccepted(url))
    const body = await response.json()
    const receipt = decodePaymentResponseHeader(response.headers.get('PAYMENT-RESPONSE'))

    expect(response.status).toBe(200)
    expect(body.report).toBeDefined()
    expect(receipt).toMatchObject({ success: true, network: 'eip155:84532', payer: PAYER })
    expect(receipt.transaction).toMatch(/^0x[0-9a-f]{64}$/)
    expect(body.receipt).toMatchObject({ transaction: receipt.transaction, payer: PAYER })
    expect(facilitator.settlements).toHaveLength(1)
  })

  it('rejects a payment for a different amount and settles nothing', async () => {
    const { url, facilitator } = await start()

    const response = await pay(url, await readAccepted(url), { value: '1' })

    expect(response.status).toBe(402)
    expect(facilitator.settlements).toHaveLength(0)
  })

  it('rejects a payment to another recipient and settles nothing', async () => {
    const { url, facilitator } = await start()

    const response = await pay(url, await readAccepted(url), { to: PAYER })

    expect(response.status).toBe(402)
    expect(facilitator.settlements).toHaveLength(0)
  })

  it('rejects an expired authorization and settles nothing', async () => {
    const { url, facilitator } = await start()

    const response = await pay(url, await readAccepted(url), { validBefore: '1' })

    expect(response.status).toBe(402)
    expect(facilitator.settlements).toHaveLength(0)
  })

  it('does not charge the same authorization twice', async () => {
    const { url, facilitator } = await start()
    const accepted = await readAccepted(url)

    const first = await pay(url, accepted)
    const second = await pay(url, accepted)

    expect(first.status).toBe(200)
    expect(second.status).toBe(402)
    expect(facilitator.settlements).toHaveLength(1)
  })

  it('answers 402 and settles nothing when the payment header is garbage', async () => {
    const { url, facilitator } = await start()

    const response = await fetch(url, { headers: { 'PAYMENT-SIGNATURE': 'not-base64-json' } })

    expect(response.status).toBe(402)
    expect(facilitator.settlements).toHaveLength(0)
  })
})

describe('simulated cases', () => {
  it('loses the response after settling', async () => {
    const { url, facilitator } = await start({ SIMULATED_LOSE_RESPONSE: 'true' })
    const accepted = await readAccepted(url)

    await expect(pay(url, accepted)).rejects.toThrow()

    expect(facilitator.settlements).toHaveLength(1)
  })

  it('delays the response', async () => {
    const { url } = await start({ SIMULATED_DELAY_MS: '200' })
    const accepted = await readAccepted(url)

    const startedAt = Date.now()
    const response = await pay(url, accepted)

    expect(response.status).toBe(200)
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(190)
  })
})

describe('redirects', () => {
  it.each([
    ['GET', '/report/', 402],
    ['GET', '/other', 404],
    ['POST', '/report', 404]
  ])('%s %s answers %i and never redirects', async (method, path, status) => {
    const { url } = await start()

    const response = await fetch(new URL(path, url), { method, redirect: 'manual' })

    expect(response.status).toBe(status)
    expect(response.headers.get('location')).toBeNull()
  })
})

describe('loadConfig', () => {
  it('uses the demo defaults', () => {
    expect(loadConfig({ PAY_TO })).toMatchObject({
      payTo: PAY_TO,
      priceUnits: '20000',
      network: 'eip155:84532',
      asset: USDC_BASE_SEPOLIA,
      facilitatorUrl: 'https://x402.org/facilitator',
      mode: 'public',
      port: 4021
    })
  })

  it.each([
    ['PAY_TO is missing', {}],
    ['PAY_TO is not an address', { PAY_TO: 'hello' }],
    ['the network has no known asset', { PAY_TO, NETWORK: 'eip155:1' }],
    ['the mode is unknown', { PAY_TO, MODE: 'both' }],
    ['the price is not a whole number', { PAY_TO, PRICE_UNITS: '0.02' }]
  ])('fails when %s', (_, env) => {
    expect(() => loadConfig(env)).toThrow()
  })
})
