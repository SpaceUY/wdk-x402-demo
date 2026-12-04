// Test-only import of the buyer module source: the demo itself never depends on it.
import { createX402Codec } from '../../wdk-protocol-x402-evm/src/client/x402-codec.js'

import { loadConfig } from './config.js'
import { createSimulatedFacilitator } from './simulated-facilitator.js'
import { createSellerServer } from './server.js'

const PAY_TO = '0x2222222222222222222222222222222222222222'

it('the buyer codec (B1) reads the 402 that the seller returns', async () => {
  const config = loadConfig({ PAY_TO, MODE: 'simulated' })
  const server = await createSellerServer(config, createSimulatedFacilitator(config))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/report`)
    const offer = await createX402Codec().readOffer(response)

    expect(offer.x402Version).toBe(2)
    expect(offer.accepts).toHaveLength(1)
    expect(offer.accepts[0]).toMatchObject({
      scheme: 'exact',
      network: 'eip155:84532',
      asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
      amount: 20000n,
      payTo: PAY_TO,
      maxTimeoutSeconds: 300
    })
    expect(offer.accepts[0].raw.extra).toEqual({ name: 'USDC', version: '2' })
  } finally {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
  }
})
