/* global Bare */
// Minimal smoke of the native x402 flow with the forks installed from tarballs. It runs on Node and on Bare, so it uses no Node-only module:
//   node controlled-cases/native-smoke.js
//   bare controlled-cases/native-smoke.js
// X402ProtocolEvm, the real protocol of the module, is registered with wdk.registerProtocol and asked for with getX402Protocol.
// A policy that allows both operations lets authorizePayment sign once; a policy that denies the signature leaves 0 signatures,
// a `rejected` with POLICY_DENIED and the reservation released.
import WDK from '@tetherto/wdk'
import WdkPolicies from '@tetherto/wdk-policies'
import { X402Protocol } from '@tetherto/wdk-wallet/protocols'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import { ASSET_CATALOG, createMemorySpendStore } from '@space-uy/wdk-protocol-x402-evm'
import { X402ProtocolEvm } from '@space-uy/wdk-protocol-x402-evm/native'

const BLOCKCHAIN = 'base-sepolia'
const LABEL = 'x402'
const NETWORK = 'eip155:84532'
const ORIGIN = 'https://seller.example'
const PAY_TO = '0x2222222222222222222222222222222222222222'
const AMOUNT = 20_000n
const ASSET = ASSET_CATALOG[0].contract // USDC on Base Sepolia

// The request the client hands to authorizePayment, for the address of the account that will sign it.
function requestFor (payer) {
  const validAfter = Math.floor(Date.now() / 1000) - 10
  const intent = { paymentId: 'smoke-1', method: 'GET', origin: ORIGIN, path: '/report', x402Version: 2, scheme: 'exact', network: NETWORK, asset: ASSET, assetId: 'USDC', payer, payTo: PAY_TO, amount: AMOUNT, validAfter, validBefore: validAfter + 300, nonce: '0x' + '33'.repeat(32) }
  const field = (name, type) => ({ name, type })
  return {
    intent,
    fingerprint: 'smoke',
    typedData: {
      domain: { name: 'USDC', version: '2', chainId: 84532, verifyingContract: ASSET },
      types: { TransferWithAuthorization: [field('from', 'address'), field('to', 'address'), field('value', 'uint256'), field('validAfter', 'uint256'), field('validBefore', 'uint256'), field('nonce', 'bytes32')] },
      primaryType: 'TransferWithAuthorization',
      message: { from: payer, to: PAY_TO, value: AMOUNT, validAfter: BigInt(validAfter), validBefore: BigInt(intent.validBefore), nonce: intent.nonce }
    },
    observedBalance: 10n ** 9n
  }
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
  const store = createMemorySpendStore()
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
    .registerProtocol(BLOCKCHAIN, LABEL, X402ProtocolEvm, {
      network: NETWORK,
      assets: ASSET_CATALOG,
      rules: { allowedOrigins: [ORIGIN], allowedRecipients: [PAY_TO], maxPerPayment: { USDC: AMOUNT }, maxValiditySeconds: 300 },
      budget: { id: 'smoke', dailyLimits: { USDC: 50_000n }, store }
    })
  new WdkPolicies().attach(wdk, BLOCKCHAIN).register({ id: 'smoke', name: 'Smoke policy', scope: 'project', rules })

  const account = await wdk.getAccount(BLOCKCHAIN, 0)
  return { wdk, protocol: account.getX402Protocol(LABEL), store, request: requestFor(await account.getAddress()), signatures: () => signatures }
}

const runtime = typeof Bare !== 'undefined' ? `bare ${Bare.version}` : `node ${process.version}`
console.log(`native smoke on ${runtime}`)

const allowed = await createGovernedProtocol([allowAuthorize, signature('ALLOW')])
const copy = structuredClone(allowed.request)
check(copy.intent.amount === AMOUNT && copy.observedBalance === 10n ** 9n && copy.typedData.message.value === AMOUNT, 'structuredClone keeps the bigint of a request')
check(allowed.protocol instanceof X402ProtocolEvm && allowed.protocol instanceof X402Protocol, 'getX402Protocol returns X402ProtocolEvm (instanceof)')
const result = await allowed.protocol.authorizePayment(allowed.request)
check(result.status === 'signed' && /^0x[0-9a-fA-F]{130}$/.test(result.signature), 'allowed: authorizePayment signs')
check(allowed.signatures() === 1, 'allowed: 1 signature')

const denied = await createGovernedProtocol([allowAuthorize, signature('DENY')])
const denial = await denied.protocol.authorizePayment(denied.request)
check(denial.status === 'rejected' && denial.error.code === 'POLICY_DENIED', 'denied: rejected with POLICY_DENIED')
check(denial.error.cause?.name === 'PolicyViolationError' && denial.error.cause.policyId === 'smoke' && denial.error.cause.ruleName === 'deny-signature', 'denied: the policy error is kept as the cause')
check(denied.signatures() === 0, 'denied: 0 signatures')
check((await denied.store.get({ budgetId: 'smoke', paymentId: 'smoke-1' })).status === 'rejected', 'denied: the reservation is released as rejected')

allowed.wdk.dispose()
denied.wdk.dispose()
console.log(`native smoke OK on ${runtime}`)
