import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from '@x402/core/http'
import { validatePaymentRequired } from '@x402/core/schemas'
import type { PaymentRequirements } from '@x402/core/types'
import type { SpendEntry } from '@space-uy/wdk-protocol-x402-evm'
import { formatUnits } from 'viem'

import { createSqliteSpendStore } from '../sqlite-store/create-sqlite-spend-store.js'
import { createDemoAccount } from './demo-account.ts'

// The app's rules. with-module.ts has the same numbers in its config.
const NETWORK = 'eip155:84532'
const BUDGET_ID = 'manual'
const MAX_PER_PAYMENT = 20_000n
const DAILY_LIMIT = 50_000n
const MAX_VALIDITY_SECONDS = 300

// The token the app knows how to pay with: USDC on Base Sepolia.
const USDC = {
  symbol: 'USDC',
  contract: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  decimals: 6,
  domain: { name: 'USDC', version: '2' }
}

const required = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const sellerUrl = required('SELLER_URL')
const rpcUrl = required('RPC_URL')
const payTo = required('PAY_TO')
const storePath = process.env.STORE_PATH ?? './data/manual.sqlite'
mkdirSync(dirname(storePath), { recursive: true })

const account = createDemoAccount(required('BUYER_PRIVATE_KEY') as `0x${string}`, rpcUrl)

// Only the store methods this client calls, written down by hand; the entry it reserves is the module's SpendEntry type.
type Key = { budgetId: string, paymentId: string }
type Evidence = { kind: string, txHash?: string, code?: string, detail?: string }
type Entry = { status: 'pending' | 'settled' | 'rejected' | 'released', fingerprint: string, assetId: string, amount: bigint, evidence?: Evidence }
type Store = {
  get: (key: Key) => Promise<Entry | null>
  getReserved: (query: { payer: string, network: string, asset: string }) => Promise<bigint>
  reservePending: (entry: Omit<SpendEntry, 'status' | 'evidence'>, limits: { dailyLimit: bigint, observedBalance: bigint }) =>
    Promise<{ outcome: 'won' | 'existing' | 'conflict' | 'limit_exceeded', entry?: Entry, code?: string }>
  confirm: (key: Key, evidence: Evidence) => Promise<Entry>
  release: (key: Key, evidence: Evidence) => Promise<Entry>
}
const store = createSqliteSpendStore(storePath) as Store

// One payment option from the 402, with the amount as a bigint.
type Option = {
  network: string
  asset: string
  amount: bigint
  payTo: string
  maxTimeoutSeconds: number
  raw: PaymentRequirements
}

// Step 1: read the 402. The offer comes base64 in the PAYMENT-REQUIRED header.
function readOffer (response: Response): Option[] {
  if (response.status !== 402) throw new Error(`Expected a 402 response, got ${response.status}`)
  const header = response.headers.get('PAYMENT-REQUIRED')
  if (!header) throw new Error('The 402 has no PAYMENT-REQUIRED header')

  let offer: ReturnType<typeof decodePaymentRequiredHeader>
  try {
    offer = decodePaymentRequiredHeader(header)
    if (offer.x402Version === 2) validatePaymentRequired(offer)
  } catch (cause) {
    throw new Error('Invalid PAYMENT-REQUIRED header', { cause })
  }
  if (offer.x402Version !== 2) throw new Error(`Unsupported x402 version: ${offer.x402Version}`)

  return offer.accepts
    .filter((raw) => raw.scheme === 'exact')
    .map((raw) => {
      // BigInt('0x4E20') or BigInt(' 20 ') would accept things that are not a plain amount, so only digits pass.
      if (!/^\d+$/.test(raw.amount)) throw new Error('Invalid amount in offer')
      // A zero or negative validity would sign an authorization that was never valid and leave a reservation stuck.
      if (!Number.isSafeInteger(raw.maxTimeoutSeconds) || raw.maxTimeoutSeconds <= 0) throw new Error('Invalid maxTimeoutSeconds in offer')
      return { network: raw.network, asset: raw.asset, amount: BigInt(raw.amount), payTo: raw.payTo, maxTimeoutSeconds: raw.maxTimeoutSeconds, raw }
    })
}

const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

// A denial before signing. Its code is what the "blocked" line prints.
class Blocked extends Error {
  code: string
  constructor (code: string, message: string) {
    super(message)
    this.code = code
  }
}

// Step 2a: the app's rules for one option. Returns the first rule it breaks, or undefined.
function ruleViolation (option: Option, target: URL): Blocked | undefined {
  // This app only talks to the seller of SELLER_URL, so here the rule always holds; an app with several sellers would list them.
  if (target.origin !== new URL(sellerUrl).origin) return new Blocked('ORIGIN_NOT_ALLOWED', 'The origin is not allowed')
  if (option.network !== NETWORK) return new Blocked('NO_FUNDED_NETWORK', `Network ${option.network} is not configured`)
  if (!sameAddress(option.asset, USDC.contract)) return new Blocked('UNSUPPORTED_ASSET', `Token ${option.asset} is not USDC`)
  // The offer says which EIP-712 domain the token uses. It must be the one of the USDC table, or the signature would be useless.
  const { name, version } = option.raw.extra ?? {}
  if (typeof name !== 'string' || typeof version !== 'string') return new Blocked('UNSUPPORTED_ASSET', 'The offer has no EIP-712 domain for the token')
  if (name !== USDC.domain.name || version !== USDC.domain.version) return new Blocked('INTENT_MISMATCH', 'The token domain of the offer is not the one of the USDC table')
  if (!sameAddress(option.payTo, payTo)) return new Blocked('RECIPIENT_NOT_ALLOWED', `Recipient ${option.payTo} is not allowed`)
  if (option.amount > MAX_PER_PAYMENT) return new Blocked('AMOUNT_ABOVE_LIMIT', 'The amount is above the per-payment limit')
  if (option.maxTimeoutSeconds > MAX_VALIDITY_SECONDS) return new Blocked('AUTHORIZATION_TOO_LONG', 'The offer asks for too much validity')
}

// Step 2b: of the options that follow the rules, the first one the wallet can pay.
// Free balance = what the chain says minus what other open payments already hold in the store.
async function selectOption (options: Option[], target: URL) {
  const violations = options.map((option) => ruleViolation(option, target))
  const allowed = options.filter((_, index) => !violations[index])
  if (!allowed.length) throw violations.find(Boolean) ?? new Blocked('NO_FUNDED_NETWORK', 'The offer has no payment options')

  const payer = await account.getAddress()
  const observedBalance = await account.getTokenBalance(USDC.contract)
  const reserved = await store.getReserved({ payer, network: NETWORK, asset: USDC.contract })
  const option = allowed.find(({ amount }) => observedBalance - reserved >= amount)
  if (!option) throw new Blocked('NO_FUNDED_NETWORK', `Free balance ${observedBalance - reserved} is not enough`)
  return { option, payer, observedBalance }
}

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

// The same method and URL always give the same hash, so a repeated paymentId can tell "same request" from "another one".
async function fingerprintOf (target: URL): Promise<string> {
  const normalized = new URL(target.href)
  normalized.hash = ''
  normalized.searchParams.sort()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`GET ${normalized.href}`))
  return toHex(new Uint8Array(digest))
}

// The validity starts 10 seconds in the past to absorb a clock that is a little behind the chain's.
const CLOCK_SKEW_SECONDS = 10

// Step 3a: everything the app is about to pay, as plain data. This is what gets stored and checked.
function buildIntent (paymentId: string, target: URL, option: Option, payer: string) {
  const signedAt = Math.floor(Date.now() / 1000)
  return {
    paymentId,
    origin: target.origin,
    network: option.network,
    asset: USDC.contract,
    assetId: USDC.symbol,
    payer,
    payTo: option.payTo,
    amount: option.amount,
    validAfter: signedAt - CLOCK_SKEW_SECONDS,
    // Counted from the moment of signing, so the clock margin never eats the validity the offer asked for.
    validBefore: signedAt + Math.min(option.maxTimeoutSeconds, MAX_VALIDITY_SECONDS),
    nonce: '0x' + toHex(crypto.getRandomValues(new Uint8Array(32)))
  }
}
type Intent = ReturnType<typeof buildIntent>

// Step 3b: the EIP-3009 message the wallet signs ("this payer lets this recipient take this amount until this time").
// It is built from the intent and the USDC table, never from the raw offer.
function buildTypedData (intent: Intent) {
  return {
    domain: { name: USDC.domain.name, version: USDC.domain.version, chainId: Number(intent.network.split(':')[1]), verifyingContract: intent.asset },
    types: {
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' }
      ]
    },
    primaryType: 'TransferWithAuthorization',
    message: {
      from: intent.payer,
      to: intent.payTo,
      value: intent.amount,
      validAfter: BigInt(intent.validAfter),
      validBefore: BigInt(intent.validBefore),
      nonce: intent.nonce
    }
  }
}

// Step 4: hold the amount in the store before signing. Only the call that gets "won" may sign.
// Returns { won } when this call holds the reservation, or { existing } with the stored attempt when another call got there first.
async function reserve (intent: Intent, fingerprint: string, observedBalance: bigint): Promise<{ won: true } | { existing: Entry }> {
  const result = await store.reservePending({
    budgetId: BUDGET_ID,
    paymentId: intent.paymentId,
    fingerprint,
    utcDay: new Date(intent.validAfter * 1000).toISOString().slice(0, 10),
    network: intent.network,
    assetId: intent.assetId,
    contract: intent.asset,
    amount: intent.amount,
    payer: intent.payer,
    payTo: intent.payTo,
    validAfter: intent.validAfter,
    validBefore: intent.validBefore,
    nonce: intent.nonce
  }, { dailyLimit: DAILY_LIMIT, observedBalance })

  if (result.outcome === 'won') return { won: true }
  if (result.outcome === 'existing' && result.entry) return { existing: result.entry }
  if (result.outcome === 'conflict') throw new Blocked('PAYMENT_ID_CONFLICT', 'The paymentId already belongs to another resource')
  if (result.outcome === 'limit_exceeded') throw new Blocked(result.code ?? 'DAILY_BUDGET_EXCEEDED', 'The payment does not fit the budget or the free balance')
  // Anything else, even an "existing" with no entry, must never reach the signature.
  throw new Error(`The spend store answered an unknown outcome: ${String(result.outcome)}`)
}

// Step 5: sign, once. If a policy of the wallet denies it, the reservation is released with proof that nothing was signed.
async function sign (intent: Intent): Promise<string> {
  try {
    const signature = await account.signTypedData(buildTypedData(intent))
    if (!/^0x[0-9a-fA-F]+$/.test(signature)) throw new Error('The signer did not return a hex signature')
    return signature
  } catch (error) {
    if ((error as Error)?.name === 'PolicyViolationError') {
      const detail = 'A policy denied the signature'
      await store.release({ budgetId: BUDGET_ID, paymentId: intent.paymentId }, { kind: 'rejected_before_signing', code: 'POLICY_DENIED', detail })
      throw new Blocked('POLICY_DENIED', detail)
    }
    // Anything else is doubtful: the signer may have signed. The payment stays pending, it is never released.
    throw new Error('The signer failed in an unknown way; the payment stays pending', { cause: error })
  }
}

// Step 6: the header that carries the payment. The SDK defines the wire format; the app only fills it in.
function paymentHeaders (option: Option, intent: Intent, signature: string): Record<string, string> {
  const { payer: from, payTo: to, nonce } = intent
  const [value, validAfter, validBefore] = [intent.amount, intent.validAfter, intent.validBefore].map(String)
  return {
    'PAYMENT-SIGNATURE': encodePaymentSignatureHeader({
      x402Version: 2,
      accepted: option.raw,
      payload: { authorization: { from, to, value, validAfter, validBefore, nonce }, signature }
    })
  }
}

// What one attempt prints: [status, detail].
type Outcome = [status: string, detail: string]
const pending = (reason: string): Outcome => ['pending', reason]

// The receipt comes base64 in the PAYMENT-RESPONSE header. Null when it is missing or unreadable.
function readReceipt (response: Response) {
  try {
    const receipt = decodePaymentResponseHeader(response.headers.get('PAYMENT-RESPONSE') ?? '')
    return typeof receipt.success === 'boolean' && receipt.network && receipt.payer ? receipt : null
  } catch {
    return null
  }
}

const isRedirect = (response: Response): boolean => response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)

// Step 7: send the signed request and record the result. The reservation is open from here:
// anything that is not a confirmed receipt stays pending, it is never a failure.
async function send (url: string, option: Option, intent: Intent, signature: string): Promise<Outcome> {
  try {
    const response = await fetch(url, { method: 'GET', headers: paymentHeaders(option, intent, signature), redirect: 'manual' })
    if (isRedirect(response)) return pending('The seller answered the authorized request with a redirect')

    const receipt = readReceipt(response)
    if (!receipt) return pending('The response has no readable receipt')
    if (!receipt.success || receipt.network !== intent.network || !sameAddress(receipt.payer ?? '', intent.payer)) {
      return pending('The receipt does not match this payment')
    }

    const txHash = receipt.transaction || undefined
    await store.confirm({ budgetId: BUDGET_ID, paymentId: intent.paymentId }, { kind: 'settlement', txHash })
    return ['settled', `${formatUnits(intent.amount, USDC.decimals)} ${intent.assetId} tx=${txHash}`]
  } catch (error) {
    // Only the error name: its message can carry the URL.
    return pending(`The authorized request did not complete (${(error as Error)?.name ?? 'Error'})`)
  }
}

// What the store already knows about an attempt, as a line to print.
function describeEntry (entry: Entry): Outcome {
  switch (entry.status) {
    case 'settled': return ['settled', `${formatUnits(entry.amount, USDC.decimals)} ${entry.assetId} tx=${entry.evidence?.txHash}`]
    case 'rejected': return ['blocked', entry.evidence?.code ?? 'POLICY_DENIED']
    case 'released': return ['released', entry.evidence?.kind ?? '']
    case 'pending': return pending('The payment is still pending; reconcile it before paying again')
    default: throw new Error('The spend store holds a status this client does not know')
  }
}

let signatures = 0

// The whole flow for one attempt. A "blocked" attempt never reached the signature.
async function pay (url: string, paymentId: string): Promise<Outcome> {
  const target = new URL(url)
  const key = { budgetId: BUDGET_ID, paymentId }
  const fingerprint = await fingerprintOf(target)

  // Asking before paying: the same paymentId never pays twice, not even after a restart.
  const known = await store.get(key)
  if (known) return known.fingerprint === fingerprint ? describeEntry(known) : ['blocked', 'PAYMENT_ID_CONFLICT']

  let first: Response
  try {
    first = await fetch(url, { method: 'GET', redirect: 'manual' })
  } catch (cause) {
    throw new Error('The request failed before any payment was made', { cause })
  }
  if (isRedirect(first)) throw new Error('The seller answered with a redirect; redirects are not followed')
  if (first.status !== 402) return ['free', 'no payment required']

  try {
    const { option, payer, observedBalance } = await selectOption(readOffer(first), target)
    const intent = buildIntent(paymentId, target, option, payer)
    const reservation = await reserve(intent, fingerprint, observedBalance)
    if ('existing' in reservation) return describeEntry(reservation.existing)

    const signature = await sign(intent)
    signatures++
    return await send(url, option, intent, signature)
  } catch (error) {
    if (error instanceof Blocked) return ['blocked', error.code]
    // The attempt may have been reserved before the failure: if it exists, it is uncertain.
    const entry = await store.get(key)
    if (entry) return describeEntry(entry)
    throw new Error('The payment failed before any attempt was created', { cause: error })
  }
}

// Same format as with-module.ts: attempt <n> | <paymentId> | <status> | <detail>
for (const attempt of [1, 2, 3]) {
  const paymentId = `manual-${attempt}`
  const [status, detail] = await pay(sellerUrl, paymentId).catch((error: Error): Outcome => ['error', error.message])
  console.log(`attempt ${attempt} | ${paymentId} | ${status} | ${detail}`)
}
console.log(`signatures: ${signatures}`)
