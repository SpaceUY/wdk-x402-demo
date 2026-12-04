// Everything comes from environment variables. The seller only needs a receiving address, never a key.

// USDC per network. The seller must offer the right token, so an unknown network is an error.
const ASSETS = {
  'eip155:84532': { contract: '0x036CbD53842c5426634e7929541eC2318f3dCF7e', eip712Domain: { name: 'USDC', version: '2' } }
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/

/**
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig (env = process.env) {
  const payTo = env.PAY_TO
  if (!payTo || !ADDRESS.test(payTo)) throw new Error('PAY_TO must be a 0x address')

  const network = env.NETWORK ?? 'eip155:84532'
  const asset = ASSETS[network]
  if (!asset) throw new Error(`No known USDC for network ${network}`)

  const priceUnits = env.PRICE_UNITS ?? '20000'
  if (!/^[1-9]\d*$/.test(priceUnits)) throw new Error('PRICE_UNITS must be a whole number of minimum units')

  const mode = env.MODE ?? 'public'
  if (mode !== 'public' && mode !== 'simulated') throw new Error('MODE must be "public" or "simulated"')

  return {
    port: Number(env.PORT ?? 4021),
    payTo,
    priceUnits,
    network,
    asset: asset.contract,
    eip712Domain: asset.eip712Domain,
    facilitatorUrl: env.FACILITATOR_URL ?? 'https://x402.org/facilitator',
    mode,
    // Only used when MODE=simulated.
    simulated: {
      delayMs: Number(env.SIMULATED_DELAY_MS ?? 0),
      loseResponse: env.SIMULATED_LOSE_RESPONSE === 'true'
    }
  }
}
