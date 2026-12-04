// A facilitator that settles in memory, for cases that are hard to provoke on a testnet.
// shortcut: it does not recover the signature, only checks the fields; upgrade if a case needs to forge a bad signature.

import { createHash } from 'node:crypto'

const sameAddress = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()

/**
 * @param {{ network: string, simulated: { delayMs: number } }} config
 * @returns {import('@x402/core/server').FacilitatorClient & { settlements: Array<{ transaction: string, payer: string, nonce: string }> }}
 */
export function createSimulatedFacilitator (config) {
  const settlements = []
  const usedNonces = new Set()

  // Returns why the payment is invalid, or null.
  function invalidReason (payload, requirements) {
    const authorization = payload.payload?.authorization
    const signature = payload.payload?.signature
    if (!authorization || typeof signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signature)) return 'invalid_payload'
    try {
      const now = BigInt(Math.floor(Date.now() / 1000))
      if (!sameAddress(authorization.to, requirements.payTo)) return 'invalid_recipient'
      if (BigInt(authorization.value) !== BigInt(requirements.amount)) return 'invalid_amount'
      if (now < BigInt(authorization.validAfter) || now >= BigInt(authorization.validBefore)) return 'invalid_time_window'
    } catch {
      return 'invalid_payload'
    }
    if (usedNonces.has(authorization.nonce)) return 'nonce_already_used'
    return null
  }

  return {
    settlements,

    async getSupported () {
      return { kinds: [{ x402Version: 2, scheme: 'exact', network: config.network }], extensions: [], signers: {} }
    },

    async verify (payload, requirements) {
      const reason = invalidReason(payload, requirements)
      return reason
        ? { isValid: false, invalidReason: reason }
        : { isValid: true, payer: payload.payload.authorization.from }
    },

    async settle (payload, requirements) {
      const reason = invalidReason(payload, requirements)
      if (reason) return { success: false, errorReason: reason, transaction: '', network: requirements.network }

      const { from, nonce } = payload.payload.authorization
      usedNonces.add(nonce) // before the delay, so two parallel settles of one nonce cannot both pass
      await new Promise((resolve) => setTimeout(resolve, config.simulated.delayMs))
      const transaction = `0x${createHash('sha256').update(nonce).digest('hex')}`
      settlements.push({ transaction, payer: from, nonce })
      return { success: true, transaction, network: requirements.network, payer: from }
    }
  }
}
