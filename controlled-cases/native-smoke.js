/* global Bare */
// Minimal smoke of the native x402 flow with the forks installed from tarballs. It runs on Node and on Bare, so it uses no Node-only module:
//   node controlled-cases/native-smoke.js
//   bare controlled-cases/native-smoke.js
// A subclass of X402Protocol is registered with wdk.registerProtocol and asked for with getX402Protocol. A policy that allows
// both operations lets authorizePayment sign once; a policy that denies the signature leaves 0 signatures.
import WDK from '@tetherto/wdk'
import WdkPolicies from '@tetherto/wdk-policies'
import { X402Protocol } from '@tetherto/wdk-wallet/protocols'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

const BLOCKCHAIN = 'base-sepolia'
const LABEL = 'x402'
const ORIGIN = 'https://seller.example'
const AMOUNT = 20_000n

class SmokeProtocol extends X402Protocol {
  async authorizePayment (request) {
    const signature = await this._account.signTypedData(request.typedData)
    return { status: 'signed', signature, entry: {} }
  }
}

const request = {
  intent: { paymentId: 'smoke-1', method: 'GET', origin: ORIGIN, path: '/report', x402Version: 2, scheme: 'exact', network: 'eip155:84532', amount: AMOUNT },
  fingerprint: 'smoke',
  typedData: {
    domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' },
    types: { TransferWithAuthorization: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }] },
    primaryType: 'TransferWithAuthorization',
    message: { to: '0x2222222222222222222222222222222222222222', value: AMOUNT }
  },
  observedBalance: 10n ** 9n
}

const allowAuthorize = { name: 'allow-authorize', operation: 'authorizePayment', action: 'ALLOW', conditions: [({ args }) => args[0].intent.origin === ORIGIN && args[0].intent.amount <= AMOUNT] }
const signature = (action) => ({ name: `${action.toLowerCase()}-signature`, operation: 'signTypedData', action, conditions: [] })

function check (condition, what) {
  if (!condition) throw new Error(`smoke failed: ${what}`)
  console.log(`ok: ${what}`)
}

// A fresh account whose raw signer is counted, with a policy governing it.
async function createGovernedProtocol (rules) {
  let signatures = 0
  const wdk = new WDK(WDK.getRandomSeedPhrase())
    // Before the policies are attached, so it counts only what a policy let through.
    .registerWallet(BLOCKCHAIN, WalletManagerEvm, { provider: 'http://127.0.0.1:1' }) // signing needs no network
    .registerMiddleware(BLOCKCHAIN, (account) => {
      const sign = account.signTypedData.bind(account)
      account.signTypedData = async (typedData) => {
        signatures++
        return await sign(typedData)
      }
    })
    .registerProtocol(BLOCKCHAIN, LABEL, SmokeProtocol, {})
  new WdkPolicies().attach(wdk, BLOCKCHAIN).register({ id: 'smoke', name: 'Smoke policy', scope: 'project', rules })

  const account = await wdk.getAccount(BLOCKCHAIN, 0)
  return { wdk, protocol: account.getX402Protocol(LABEL), signatures: () => signatures }
}

const runtime = typeof Bare !== 'undefined' ? `bare ${Bare.version}` : `node ${process.version}`
console.log(`native smoke on ${runtime}`)

const copy = structuredClone(request)
check(copy.intent.amount === AMOUNT && copy.observedBalance === 10n ** 9n && copy.typedData.message.value === AMOUNT, 'structuredClone keeps the bigint of a request')

const allowed = await createGovernedProtocol([allowAuthorize, signature('ALLOW')])
check(allowed.protocol instanceof SmokeProtocol && allowed.protocol instanceof X402Protocol, 'getX402Protocol returns the registered subclass (instanceof)')
const result = await allowed.protocol.authorizePayment(request)
check(result.status === 'signed' && /^0x[0-9a-fA-F]{130}$/.test(result.signature), 'allowed: authorizePayment signs')
check(allowed.signatures() === 1, 'allowed: 1 signature')

const denied = await createGovernedProtocol([allowAuthorize, signature('DENY')])
const error = await denied.protocol.authorizePayment(request).then(() => null, (failure) => failure)
check(error?.name === 'PolicyViolationError' && error.policyId === 'smoke' && error.ruleName === 'deny-signature', 'denied: PolicyViolationError with policyId and ruleName')
check(denied.signatures() === 0, 'denied: 0 signatures')

allowed.wdk.dispose()
denied.wdk.dispose()
console.log(`native smoke OK on ${runtime}`)
