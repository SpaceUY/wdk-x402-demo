// SQLite implementation of the SpendStore contract of wdk-protocol-x402-evm.

// Jest cannot import 'node:sqlite' (it looks for a module named 'sqlite'), so we take it from the process.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite')

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS spend_entry (
    budget_id    TEXT NOT NULL,
    payment_id   TEXT NOT NULL,
    fingerprint  TEXT NOT NULL,
    utc_day      TEXT NOT NULL,
    network      TEXT NOT NULL,
    asset_id     TEXT NOT NULL,
    contract     TEXT NOT NULL,
    amount       TEXT NOT NULL,
    payer        TEXT NOT NULL,
    pay_to       TEXT NOT NULL,
    valid_after  INTEGER NOT NULL,
    valid_before INTEGER NOT NULL,
    nonce        TEXT NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'rejected', 'released')),
    evidence     TEXT,
    reason       TEXT,
    PRIMARY KEY (budget_id, payment_id)
  );
  CREATE INDEX IF NOT EXISTS idx_spend_entry_reserved
    ON spend_entry (lower(payer), network, lower(contract), status);
  CREATE INDEX IF NOT EXISTS idx_spend_entry_day
    ON spend_entry (budget_id, asset_id, utc_day, status);
`

/** Final status reached by `release`, by the kind of evidence. */
const FINAL_BY_EVIDENCE = new Map([
  ['rejected_before_signing', 'rejected'],
  ['expired_unsettled', 'released']
])

const SQLITE_BUSY = 5
const SETUP_WAIT_MS = 10_000

/**
 * Runs `work`, and retries it with a short pause while SQLite says "database is locked".
 * Needed for the first open of a new file: switching to WAL does not honor busy_timeout
 * when other processes are opening the same file at that moment, so we wait here ourselves.
 */
function retryWhileBusy (work) {
  const deadline = Date.now() + SETUP_WAIT_MS
  for (;;) {
    try {
      return work()
    } catch (error) {
      if (error.errcode !== SQLITE_BUSY || Date.now() > deadline) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 + Math.floor(Math.random() * 40))
    }
  }
}

/**
 * Files created before `reason` existed: CREATE TABLE IF NOT EXISTS does not add columns.
 * Another process may add it at the same time, so a duplicate column is not an error.
 */
function addReasonColumn (db) {
  if (db.prepare('PRAGMA table_info(spend_entry)').all().some(({ name }) => name === 'reason')) return
  try {
    db.exec('ALTER TABLE spend_entry ADD COLUMN reason TEXT')
  } catch (error) {
    if (!/duplicate column name/i.test(error.message)) throw error
  }
}

/**
 * Opens the file and makes sure the table exists.
 * busy_timeout goes first: without a wait time a second connection dies with "database is locked"
 * (seen in an early test). If setting up fails, the handle is closed so it does not leak.
 * @param {string} path
 */
function openDatabase (path) {
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA busy_timeout = 10000')
    retryWhileBusy(() => db.exec('PRAGMA journal_mode = WAL'))
    db.exec('PRAGMA synchronous = FULL')
    retryWhileBusy(() => db.exec(SCHEMA))
    retryWhileBusy(() => addReasonColumn(db))
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

/** Amounts are stored as decimal text and added up as bigint here, never with SQL SUM (it would use floats). */
const sumAmounts = (rows) => rows.reduce((total, row) => total + BigInt(row.amount), 0n)

/** Row -> SpendEntry. `evidence` and `reason` are left out (not null) while there is none, like the memory store. */
function toEntry (row) {
  const entry = {
    budgetId: row.budget_id,
    paymentId: row.payment_id,
    fingerprint: row.fingerprint,
    utcDay: row.utc_day,
    network: row.network,
    assetId: row.asset_id,
    contract: row.contract,
    amount: BigInt(row.amount),
    payer: row.payer,
    payTo: row.pay_to,
    validAfter: row.valid_after,
    validBefore: row.valid_before,
    nonce: row.nonce,
    status: row.status
  }
  if (row.evidence !== null) entry.evidence = JSON.parse(row.evidence)
  if (row.reason !== null) entry.reason = row.reason
  return entry
}

/**
 * Persistent SpendStore on one SQLite file. Same behavior as the in-memory store of the module.
 * Atomic because every write runs in a BEGIN IMMEDIATE transaction: SQLite lets one writer at a time in,
 * also across processes. Inside a transaction we only touch the database (no RPC, HTTP or signing).
 * If another process holds the write lock for longer than busy_timeout (10 s), the call throws and
 * nothing is written. While it waits, DatabaseSync blocks the whole Node process (no timers, no I/O).
 * @param {string} path SQLite file path.
 * @returns {import('@space-uy/wdk-protocol-x402-evm').SpendStore & { close: () => void }} A SpendStore plus `close()`.
 */
export function createSqliteSpendStore (path) {
  const db = openDatabase(path)

  const selectOne = db.prepare(`
    SELECT budget_id, payment_id, fingerprint, utc_day, network, asset_id, contract, amount,
      payer, pay_to, valid_after, valid_before, nonce, status, evidence, reason
    FROM spend_entry WHERE budget_id = ? AND payment_id = ?`)
  const selectReserved = db.prepare(`
    SELECT amount FROM spend_entry
    WHERE status = 'pending' AND network = ? AND lower(payer) = lower(?) AND lower(contract) = lower(?)`)
  const selectSpentOnDay = db.prepare(`
    SELECT amount FROM spend_entry
    WHERE status IN ('pending', 'settled') AND budget_id = ? AND asset_id = ? AND utc_day = ?`)
  const insert = db.prepare(`
    INSERT INTO spend_entry (budget_id, payment_id, fingerprint, utc_day, network, asset_id, contract,
      amount, payer, pay_to, valid_after, valid_before, nonce, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`)
  const updateStatus = db.prepare('UPDATE spend_entry SET status = ?, evidence = ? WHERE budget_id = ? AND payment_id = ?')
  const updateReason = db.prepare("UPDATE spend_entry SET reason = ? WHERE budget_id = ? AND payment_id = ? AND status = 'pending'")
  const updateEvidence = db.prepare("UPDATE spend_entry SET evidence = ? WHERE budget_id = ? AND payment_id = ? AND status = 'settled'")

  /** Runs `work` in a write transaction: all of it, or none of it. */
  const inTransaction = (work) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      try { db.exec('ROLLBACK') } catch {}
      throw error
    }
  }

  const findRow = (key) => selectOne.get(key.budgetId, key.paymentId)

  const find = (key) => {
    const row = findRow(key)
    if (!row) throw new Error(`Unknown spend entry: ${key.budgetId}/${key.paymentId}`)
    return toEntry(row)
  }

  /** Open reservations of one payer, on one network, for one token, from any day. */
  const reservedFor = ({ payer, network, asset }) => sumAmounts(selectReserved.all(network, payer, asset))

  /** Settled plus open amount of the same budget, logical asset and UTC day, on every network. */
  const spentOnDay = ({ budgetId, assetId, utcDay }) => sumAmounts(selectSpentOnDay.all(budgetId, assetId, utcDay))

  /** pending -> `target`, keeping the evidence. Repeating the same transition returns the entry. */
  const transition = (key, target, evidence, verb) => inTransaction(() => {
    const entry = find(key)
    if (entry.status === 'pending') {
      updateStatus.run(target, JSON.stringify(evidence), key.budgetId, key.paymentId)
      return find(key)
    }
    if (entry.status !== target) throw new Error(`Cannot ${verb} an entry that is ${entry.status}`)
    return entry
  })

  return {
    async get (key) {
      const row = findRow(key)
      return row ? toEntry(row) : null
    },

    async getReserved (query) {
      return reservedFor(query)
    },

    /**
     * `existing` also answers for a closed (rejected or released) attempt, and the fingerprint
     * does not cover the amount: callers must check the returned entry before signing.
     */
    async reservePending (input, limits) {
      if (typeof input.amount !== 'bigint' || input.amount <= 0n) {
        throw new Error('amount must be a positive bigint')
      }
      return inTransaction(() => {
        const row = findRow(input)
        if (row) {
          const outcome = row.fingerprint === input.fingerprint ? 'existing' : 'conflict'
          return { outcome, entry: toEntry(row) }
        }

        const reserved = reservedFor({ payer: input.payer, network: input.network, asset: input.contract })
        if (limits.observedBalance - reserved < input.amount) {
          return { outcome: 'limit_exceeded', code: 'NO_FUNDED_NETWORK' }
        }
        if (spentOnDay(input) + input.amount > limits.dailyLimit) {
          return { outcome: 'limit_exceeded', code: 'DAILY_BUDGET_EXCEEDED' }
        }

        insert.run(input.budgetId, input.paymentId, input.fingerprint, input.utcDay, input.network,
          input.assetId, input.contract, String(input.amount), input.payer, input.payTo,
          input.validAfter, input.validBefore, input.nonce)
        return { outcome: 'won', entry: find(input) }
      })
    },

    async confirm (key, evidence) {
      if (evidence.kind !== 'settlement') {
        throw new Error(`confirm needs settlement evidence, got ${evidence.kind}`)
      }
      return transition(key, 'settled', evidence, 'confirm')
    },

    async release (key, evidence) {
      const target = FINAL_BY_EVIDENCE.get(evidence.kind)
      if (!target) {
        throw new Error(`release needs rejected_before_signing or expired_unsettled evidence, got ${evidence.kind}`)
      }
      return transition(key, target, evidence, 'release')
    },

    // A closed entry is returned as it is: the note can lose a race with confirm or release.
    async notePending (key, reason) {
      return inTransaction(() => {
        find(key)
        updateReason.run(reason, key.budgetId, key.paymentId)
        return find(key)
      })
    },

    async verifySettlement (key, evidence) {
      if (evidence.kind !== 'settlement' || evidence.source !== 'chain') {
        throw new Error('verifySettlement needs settlement evidence from the chain')
      }
      return inTransaction(() => {
        const entry = find(key)
        if (entry.evidence?.source === 'chain') return entry
        updateEvidence.run(JSON.stringify(evidence), key.budgetId, key.paymentId)
        return find(key)
      })
    },

    /** Closes the file. Not part of SpendStore: lets a process (or a test) reopen the same file. */
    close () {
      db.close()
    }
  }
}
