// Copied from wdk-protocol-x402-evm tests/spend-store.conformance.js @ e348a35 (feat/seller-receipt-source). Re-copy when that file changes.
// Conformance suite for any SpendStore. The module runs it on its memory store; this repo runs it on SQLite.
// `createStore` returns a fresh, empty store (sync or async) for every test.

const NETWORK = 'eip155:84532'
const CONTRACT = '0x' + 'c0'.repeat(20)
const PAYER = '0x' + '11'.repeat(20)
const PAY_TO = '0x' + '22'.repeat(20)
const NONCE = '0x' + '33'.repeat(32)

const entry = (overrides = {}) => ({
  budgetId: 'b1',
  paymentId: 'p1',
  fingerprint: 'fp-1',
  utcDay: '2026-12-04',
  network: NETWORK,
  assetId: 'USDC',
  contract: CONTRACT,
  amount: 20_000n,
  payer: PAYER,
  payTo: PAY_TO,
  validAfter: 1_000,
  validBefore: 1_300,
  nonce: NONCE,
  ...overrides
})

const limits = (overrides = {}) => ({
  dailyLimit: 1_000_000n,
  observedBalance: 1_000_000n,
  ...overrides
})

const KEY = { budgetId: 'b1', paymentId: 'p1' }
const SETTLEMENT = { kind: 'settlement', txHash: '0x' + 'ab'.repeat(32) }

/** Starts `count` calls at once, without waiting for one before the next. */
const race = (count, call) => Promise.all(Array.from({ length: count }, (_, i) => call(i)))
/** How many results have each outcome, e.g. { won: 1, existing: 4 }. */
const tally = (results) => results.reduce((count, { outcome }) => ({ ...count, [outcome]: (count[outcome] ?? 0) + 1 }), {})

export function runSpendStoreConformance (name, createStore) {
  describe(`SpendStore conformance: ${name}`, () => {
    let store
    beforeEach(async () => { store = await createStore() })

    describe('reservePending', () => {
      it('wins a new reservation and stores it as pending', async () => {
        const result = await store.reservePending(entry(), limits())
        expect(result.outcome).toBe('won')
        expect(result.entry.status).toBe('pending')
        expect(await store.get({ budgetId: 'b1', paymentId: 'p1' })).toEqual(result.entry)
      })

      it('returns existing for the same id and the same fingerprint', async () => {
        const first = await store.reservePending(entry(), limits())
        const again = await store.reservePending(entry(), limits())
        expect(again.outcome).toBe('existing')
        expect(again.entry).toEqual(first.entry)
      })

      it('returns conflict for the same id with another fingerprint', async () => {
        await store.reservePending(entry(), limits())
        const result = await store.reservePending(entry({ fingerprint: 'fp-other' }), limits())
        expect(result.outcome).toBe('conflict')
        expect(result.entry.fingerprint).toBe('fp-1')
      })

      it('lets only as many competing reservations win as the daily limit allows', async () => {
        const tight = limits({ dailyLimit: 60_000n })
        const results = await race(10, (i) => store.reservePending(entry({ paymentId: `p${i}` }), tight))
        expect(tally(results)).toEqual({ won: 3, limit_exceeded: 7 })
        for (const { outcome, code } of results) if (outcome !== 'won') expect(code).toBe('DAILY_BUDGET_EXCEEDED')
      })

      describe('with the same key at the same time', () => {
        const expectOneWinner = async (results, loser) => {
          expect(tally(results)).toEqual({ won: 1, [loser]: results.length - 1 })
          const { entry: winner } = results.find(({ outcome }) => outcome === 'won')
          for (const result of results) expect(result.entry).toEqual(winner)
          expect(await store.get(KEY)).toEqual(winner)
        }

        it('gives one won and existing to the rest when the fingerprint is the same', async () => {
          const results = await race(5, () => store.reservePending(entry(), limits()))
          await expectOneWinner(results, 'existing')
        })

        it('gives one won and conflict to the rest when the fingerprints differ', async () => {
          const results = await race(5, (i) => store.reservePending(entry({ fingerprint: `fp-${i}` }), limits()))
          await expectOneWinner(results, 'conflict')
        })
      })

      it('rejects with NO_FUNDED_NETWORK when the free balance is too low', async () => {
        await store.reservePending(entry({ paymentId: 'pA' }), limits())
        const low = limits({ observedBalance: 30_000n })
        const result = await store.reservePending(entry({ paymentId: 'pB' }), low)
        expect(result).toEqual({ outcome: 'limit_exceeded', code: 'NO_FUNDED_NETWORK' })
      })

      it('rejects with DAILY_BUDGET_EXCEEDED when the day limit would be passed', async () => {
        const tight = limits({ dailyLimit: 30_000n })
        await store.reservePending(entry({ paymentId: 'pA' }), tight)
        const result = await store.reservePending(entry({ paymentId: 'pB' }), tight)
        expect(result).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
      })

      it('shares the daily limit across networks for the same logical asset', async () => {
        const tight = limits({ dailyLimit: 20_000n })
        await store.reservePending(entry({ paymentId: 'pA' }), tight)
        const other = entry({ paymentId: 'pB', network: 'eip155:8453' })
        expect(await store.reservePending(other, tight)).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
      })

      it('does not count reservations from another day against today', async () => {
        const tight = limits({ dailyLimit: 20_000n })
        await store.reservePending(entry({ paymentId: 'pA', utcDay: '2026-12-03' }), tight)
        const today = await store.reservePending(entry({ paymentId: 'pB' }), tight)
        expect(today.outcome).toBe('won')
      })
    })

    describe('confirm', () => {
      it('moves a pending entry to settled and keeps the evidence', async () => {
        await store.reservePending(entry(), limits())
        const settled = await store.confirm(KEY, SETTLEMENT)
        expect(settled.status).toBe('settled')
        expect(settled.evidence).toEqual(SETTLEMENT)
      })

      it('is idempotent and counts the spend once', async () => {
        const cap = limits({ dailyLimit: 40_000n })
        await store.reservePending(entry(), cap)
        const first = await store.confirm(KEY, SETTLEMENT)
        expect(await store.confirm(KEY, SETTLEMENT)).toEqual(first)
        const next = await store.reservePending(entry({ paymentId: 'p2' }), cap)
        expect(next.outcome).toBe('won')
      })

      it('keeps the utcDay of the reservation', async () => {
        await store.reservePending(entry({ utcDay: '2026-12-03' }), limits())
        const settled = await store.confirm(KEY, SETTLEMENT)
        expect(settled.utcDay).toBe('2026-12-03')
      })
    })

    describe('release', () => {
      it('moves a pending entry to rejected when it was rejected before signing', async () => {
        await store.reservePending(entry(), limits())
        const evidence = { kind: 'rejected_before_signing', code: 'POLICY_DENIED' }
        const rejected = await store.release(KEY, evidence)
        expect(rejected.status).toBe('rejected')
        expect(rejected.evidence).toEqual(evidence)
      })

      it('moves a pending entry to released when the authorization expired unsettled', async () => {
        await store.reservePending(entry(), limits())
        const released = await store.release(KEY, { kind: 'expired_unsettled' })
        expect(released.status).toBe('released')
      })
    })

    describe('notePending', () => {
      it('saves the reason on a pending entry', async () => {
        await store.reservePending(entry(), limits())
        const noted = await store.notePending(KEY, 'no receipt')
        expect(noted).toMatchObject({ status: 'pending', reason: 'no receipt' })
        expect(await store.get(KEY)).toEqual(noted)
      })

      it('replaces the reason with the last one', async () => {
        await store.reservePending(entry(), limits())
        await store.notePending(KEY, 'no receipt')
        await store.notePending(KEY, 'chain not read')
        expect((await store.get(KEY)).reason).toBe('chain not read')
      })

      it.each([
        ['settled', (s) => s.confirm(KEY, SETTLEMENT)],
        ['rejected', (s) => s.release(KEY, { kind: 'rejected_before_signing', code: 'POLICY_DENIED' })],
        ['released', (s) => s.release(KEY, { kind: 'expired_unsettled' })]
      ])('returns a %s entry as it is, without throwing', async (_status, close) => {
        await store.reservePending(entry(), limits())
        const closed = await close(store)
        expect(await store.notePending(KEY, 'late')).toEqual(closed)
        expect(await store.get(KEY)).toEqual(closed)
      })

      it('throws for an unknown key', async () => {
        await expect(store.notePending(KEY, 'no receipt')).rejects.toThrow()
      })
    })

    describe('verifySettlement', () => {
      const VERIFIED = { kind: 'settlement', txHash: '0x' + 'cd'.repeat(32), source: 'chain' }

      it.each([
        ['from the seller', { ...SETTLEMENT, source: 'seller' }],
        ['without source', SETTLEMENT]
      ])('replaces the evidence of a settled entry %s with the chain one', async (_name, evidence) => {
        await store.reservePending(entry(), limits())
        await store.confirm(KEY, evidence)
        const verified = await store.verifySettlement(KEY, VERIFIED)
        expect(verified).toMatchObject({ status: 'settled', evidence: VERIFIED })
        expect(await store.get(KEY)).toEqual(verified)
      })

      it('returns an entry already verified as it is', async () => {
        await store.reservePending(entry(), limits())
        const first = await store.confirm(KEY, { ...SETTLEMENT, source: 'chain' })
        expect(await store.verifySettlement(KEY, VERIFIED)).toEqual(first)
        expect(await store.get(KEY)).toEqual(first)
      })

      it.each([
        ['pending', async () => {}],
        ['rejected', (s) => s.release(KEY, { kind: 'rejected_before_signing', code: 'POLICY_DENIED' })],
        ['released', (s) => s.release(KEY, { kind: 'expired_unsettled' })]
      ])('returns a %s entry as it is, without throwing', async (_status, close) => {
        await store.reservePending(entry(), limits())
        await close(store)
        const before = await store.get(KEY)
        expect(await store.verifySettlement(KEY, VERIFIED)).toEqual(before)
        expect(await store.get(KEY)).toEqual(before)
      })

      it('throws on evidence that is not a settlement from the chain', async () => {
        await store.reservePending(entry(), limits())
        await store.confirm(KEY, { ...SETTLEMENT, source: 'seller' })
        await expect(store.verifySettlement(KEY, { ...SETTLEMENT, source: 'seller' })).rejects.toThrow()
        await expect(store.verifySettlement(KEY, { kind: 'expired_unsettled', source: 'chain' })).rejects.toThrow()
        expect((await store.get(KEY)).evidence.source).toBe('seller')
      })

      it('throws for an unknown key', async () => {
        await expect(store.verifySettlement(KEY, VERIFIED)).rejects.toThrow()
      })
    })

    describe('idempotence and invalid transitions', () => {
      const REJECTION = { kind: 'rejected_before_signing', code: 'POLICY_DENIED' }
      const EXPIRY = { kind: 'expired_unsettled' }
      const reserve = () => store.reservePending(entry(), limits())

      it('returns the existing entry when release is repeated', async () => {
        await reserve()
        const first = await store.release(KEY, REJECTION)
        expect(await store.release(KEY, REJECTION)).toEqual(first)
      })

      it('throws when confirming an entry that was rejected, and leaves it rejected', async () => {
        await reserve()
        await store.release(KEY, REJECTION)
        await expect(store.confirm(KEY, SETTLEMENT)).rejects.toThrow()
        expect((await store.get(KEY)).status).toBe('rejected')
      })

      it('throws when confirming an entry that was released, and leaves it released', async () => {
        await reserve()
        await store.release(KEY, EXPIRY)
        await expect(store.confirm(KEY, SETTLEMENT)).rejects.toThrow()
        expect((await store.get(KEY)).status).toBe('released')
      })

      it('throws when releasing a settled entry, and leaves it settled', async () => {
        await reserve()
        await store.confirm(KEY, SETTLEMENT)
        await expect(store.release(KEY, REJECTION)).rejects.toThrow()
        expect((await store.get(KEY)).status).toBe('settled')
      })

      it('throws when releasing with the other final outcome, and keeps the first one', async () => {
        await reserve()
        await store.release(KEY, REJECTION)
        await expect(store.release(KEY, EXPIRY)).rejects.toThrow()
        expect((await store.get(KEY)).status).toBe('rejected')
      })

      it('keeps the first evidence when confirm is repeated with another one', async () => {
        await reserve()
        await store.confirm(KEY, SETTLEMENT)
        const again = await store.confirm(KEY, { kind: 'settlement', txHash: '0x' + 'cd'.repeat(32) })
        expect(again.evidence).toEqual(SETTLEMENT)
      })

      it('throws on evidence of the wrong kind', async () => {
        await reserve()
        await expect(store.confirm(KEY, EXPIRY)).rejects.toThrow()
        await expect(store.release(KEY, SETTLEMENT)).rejects.toThrow()
      })

      it('lets only one of a simultaneous confirm and release finish', async () => {
        await reserve()
        const results = await Promise.allSettled([store.confirm(KEY, SETTLEMENT), store.release(KEY, EXPIRY)])
        expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
        const { value: finished } = results.find(({ status }) => status === 'fulfilled')
        expect(await store.get(KEY)).toEqual(finished)
      })

      it('throws on an unknown key', async () => {
        await expect(store.confirm(KEY, SETTLEMENT)).rejects.toThrow()
        await expect(store.release(KEY, REJECTION)).rejects.toThrow()
      })
    })

    describe('get', () => {
      it('returns null for an unknown key', async () => {
        expect(await store.get(KEY)).toBeNull()
      })
    })

    describe('getReserved', () => {
      const query = { payer: PAYER, network: NETWORK, asset: CONTRACT }

      it('is zero when nothing is reserved', async () => {
        expect(await store.getReserved(query)).toBe(0n)
      })

      it('sums open reservations from any day', async () => {
        await store.reservePending(entry({ paymentId: 'pA', utcDay: '2026-12-03' }), limits())
        await store.reservePending(entry({ paymentId: 'pB' }), limits())
        expect(await store.getReserved(query)).toBe(40_000n)
      })

      it('ignores settled, rejected and released entries', async () => {
        for (const id of ['pA', 'pB', 'pC']) await store.reservePending(entry({ paymentId: id }), limits())
        await store.confirm({ budgetId: 'b1', paymentId: 'pA' }, SETTLEMENT)
        await store.release({ budgetId: 'b1', paymentId: 'pB' }, { kind: 'rejected_before_signing' })
        await store.release({ budgetId: 'b1', paymentId: 'pC' }, { kind: 'expired_unsettled' })
        expect(await store.getReserved(query)).toBe(0n)
      })

      it('matches addresses ignoring case', async () => {
        await store.reservePending(entry({ payer: '0x' + 'aB'.repeat(20) }), limits())
        const lower = { ...query, payer: '0x' + 'ab'.repeat(20) }
        expect(await store.getReserved(lower)).toBe(20_000n)
        expect(await store.getReserved({ ...lower, asset: '0x' + 'C0'.repeat(20) })).toBe(20_000n)
      })

      it('does not count other payers, networks or assets', async () => {
        await store.reservePending(entry(), limits())
        expect(await store.getReserved({ ...query, payer: '0x' + '44'.repeat(20) })).toBe(0n)
        expect(await store.getReserved({ ...query, network: 'eip155:8453' })).toBe(0n)
        expect(await store.getReserved({ ...query, asset: '0x' + 'd0'.repeat(20) })).toBe(0n)
      })
    })

    describe('daily limit and isolation', () => {
      const tight = () => limits({ dailyLimit: 20_000n })

      it('shares the daily limit across payers of the same budget', async () => {
        await store.reservePending(entry({ paymentId: 'pA' }), tight())
        const other = entry({ paymentId: 'pB', payer: '0x' + '44'.repeat(20) })
        expect(await store.reservePending(other, tight())).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
      })

      it('keeps budgets separate by budgetId', async () => {
        await store.reservePending(entry({ budgetId: 'b1' }), tight())
        const result = await store.reservePending(entry({ budgetId: 'b2' }), tight())
        expect(result.outcome).toBe('won')
      })

      it('frees the daily limit when an entry is released', async () => {
        await store.reservePending(entry(), tight())
        await store.release(KEY, { kind: 'expired_unsettled' })
        const next = await store.reservePending(entry({ paymentId: 'p2' }), tight())
        expect(next.outcome).toBe('won')
      })

      it('does not let callers change stored entries', async () => {
        const { entry: stored } = await store.reservePending(entry(), limits())
        stored.status = 'settled'
        expect((await store.get(KEY)).status).toBe('pending')
      })

      it('does not let callers change what get returns', async () => {
        await store.reservePending(entry(), limits())
        const fetched = await store.get(KEY)
        fetched.status = 'settled'
        expect((await store.get(KEY)).status).toBe('pending')
      })

      it('keeps counting a settled entry against the daily limit', async () => {
        await store.reservePending(entry(), tight())
        await store.confirm(KEY, SETTLEMENT)
        const next = await store.reservePending(entry({ paymentId: 'p2' }), tight())
        expect(next).toEqual({ outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' })
      })

      it('frees the daily limit when an entry is rejected before signing', async () => {
        await store.reservePending(entry(), tight())
        await store.release(KEY, { kind: 'rejected_before_signing' })
        const next = await store.reservePending(entry({ paymentId: 'p2' }), tight())
        expect(next.outcome).toBe('won')
      })

      it('keeps logical assets apart inside one budget', async () => {
        await store.reservePending(entry(), tight())
        const other = entry({ paymentId: 'p2', assetId: 'EURC', contract: '0x' + 'e0'.repeat(20) })
        expect((await store.reservePending(other, tight())).outcome).toBe('won')
      })
    })

    describe('amount and limit edges', () => {
      it('accepts a balance exactly equal to the amount', async () => {
        const exact = limits({ observedBalance: 20_000n })
        expect((await store.reservePending(entry(), exact)).outcome).toBe('won')
      })

      it('reports NO_FUNDED_NETWORK when both the balance and the daily limit fail', async () => {
        const none = limits({ observedBalance: 0n, dailyLimit: 0n })
        expect(await store.reservePending(entry(), none)).toEqual({ outcome: 'limit_exceeded', code: 'NO_FUNDED_NETWORK' })
      })

      it('rejects amounts that are not positive bigints and stores nothing', async () => {
        for (const amount of [0n, -50n, 20_000]) {
          await expect(store.reservePending(entry({ amount }), limits())).rejects.toThrow()
        }
        expect(await store.get(KEY)).toBeNull()
      })

      it('keeps amounts above 2^53 exact', async () => {
        const big = 2n ** 70n
        const huge = limits({ dailyLimit: 2n ** 80n, observedBalance: 2n ** 80n })
        await store.reservePending(entry({ amount: big }), huge)
        expect(await store.getReserved({ payer: PAYER, network: NETWORK, asset: CONTRACT })).toBe(big)
        await store.confirm(KEY, SETTLEMENT)
        expect((await store.get(KEY)).amount).toBe(big)
      })
    })
  })
}
