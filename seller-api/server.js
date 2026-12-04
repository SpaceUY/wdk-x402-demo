import { createServer } from 'node:http'

import { HTTPFacilitatorClient, x402HTTPResourceServer as HttpResourceServer, x402ResourceServer as ResourceServer } from '@x402/core/server'
import { ExactEvmScheme } from '@x402/evm/exact/server'

import { createSimulatedFacilitator } from './simulated-facilitator.js'

const ROUTE = 'GET /report'

const createFacilitator = (config) => config.mode === 'simulated'
  ? createSimulatedFacilitator(config)
  : new HTTPFacilitatorClient({ url: config.facilitatorUrl })

const toAdapter = (req, url) => ({
  getHeader: (name) => [req.headers[name.toLowerCase()]].flat()[0],
  getMethod: () => req.method,
  getPath: () => url.pathname,
  getUrl: () => url.href,
  getAcceptHeader: () => req.headers.accept ?? '',
  getUserAgent: () => req.headers['user-agent'] ?? ''
})

function send (res, status, headers, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify(body ?? {}))
}

/**
 * Creates the seller server. It does not listen: the caller does.
 * The seller never answers with a redirect: other paths and methods get a 404, never a 3xx.
 * @param {ReturnType<import('./config.js').loadConfig>} config
 * @param {import('@x402/core/server').FacilitatorClient} [facilitator]
 */
export async function createSellerServer (config, facilitator = createFacilitator(config)) {
  const resourceServer = new ResourceServer(facilitator).register(config.network, new ExactEvmScheme())
  const http = new HttpResourceServer(resourceServer, {
    [ROUTE]: {
      accepts: {
        scheme: 'exact',
        network: config.network,
        payTo: config.payTo,
        price: { amount: config.priceUnits, asset: config.asset, extra: config.eip712Domain },
        maxTimeoutSeconds: 300
      },
      description: 'Demo report',
      mimeType: 'application/json'
    }
  })
  // Also checks that the facilitator supports this scheme and network, so a wrong setup fails at startup.
  await http.initialize()

  async function handle (req, res) {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`)
    const result = await http.processHTTPRequest({ adapter: toAdapter(req, url), path: url.pathname, method: req.method })

    if (result.type === 'no-payment-required') return send(res, 404, {}, { error: 'not_found' })
    if (result.type === 'payment-error') return send(res, result.response.status, result.response.headers, result.response.body)

    const settlement = await http.processSettlement(result.paymentPayload, result.paymentRequirements, result.declaredExtensions)
    if (!settlement.success) return send(res, settlement.response.status, settlement.response.headers, settlement.response.body)

    // The payment is already settled here: dropping the connection leaves the buyer without an answer.
    if (config.mode === 'simulated' && config.simulated.loseResponse) return req.socket.destroy()

    const { transaction, network, payer } = settlement
    send(res, 200, settlement.headers, {
      report: { title: 'Demo report', generatedAt: new Date().toISOString() },
      receipt: { success: true, transaction, network, payer }
    })
  }

  return createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error('seller error:', error.message)
      send(res, 500, {}, { error: 'internal_error' })
    })
  })
}
