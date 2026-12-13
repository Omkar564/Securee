import { v4 as uuidv4 } from 'uuid';
import { pool } from '../../db/pool';
import { completeExternalTransfer } from '../transfers/engine';

export interface BankRow {
  reference: string;
  amountPaise: bigint;
  status: string; // 'SUCCESS' | 'COMPLETED' | 'FAILED'
  rowNumber: number;
}

export interface LedgerRef {
  transferId: string;
  reference: string;
  amountPaise: bigint;
  status: string; // 'COMPLETED' | 'PENDING' | 'FAILED' | 'REVERSED'
}

export interface ReconItemResult {
  reference: string;
  class: 'MATCHED' | 'MISSING_IN_BANK' | 'MISSING_IN_LEDGER' | 'DUPLICATE' | 'AMOUNT_MISMATCH' | 'STATUS_MISMATCH';
  ledgerAmount: bigint | null;
  bankAmount: bigint | null;
  ledgerStatus: string | null;
  bankStatus: string | null;
  resolution: 'AUTO_RESOLVED' | 'EXCEPTION' | 'PENDING_STATUS_CHECK' | 'NONE';
  transferId?: string;
}

export interface ReconReport {
  runId: string;
  startedAt: string;
  finishedAt: string;
  totalLedger: number;
  totalBank: number;
  matched: number;
  matchRate: number; // percentage (e.g. 54.5)
  counts: {
    matched: number;
    amountMismatch: number;
    statusMismatch: number;
    duplicate: number;
    missingInLedger: number;
    missingInBank: number;
  };
  items: ReconItemResult[];
  exceptionsCount: number;
}

/**
 * Implements Algorithm 1: Reconciliation Matching from the paper.
 */
export async function runReconciliationMatching(
  bankRows: BankRow[],
  triggeredBy: 'NIGHTLY' | 'MANUAL' = 'MANUAL',
  fileId?: string,
  referencePrefix?: string
): Promise<ReconReport> {
  const startedAt = new Date().toISOString();
  const runId = uuidv4();

  // 1. Fetch relevant external transfers / ledger records from database
  let query = 'SELECT id AS transfer_id, bank_reference, amount_paise, status FROM transfers WHERE bank_reference IS NOT NULL';
  const params: any[] = [];
  if (referencePrefix) {
    query += ' AND bank_reference LIKE $1';
    params.push(`${referencePrefix}%`);
  }

  const { rows: transferRows } = await pool.query(query, params);

  // Index ledger entries by reference
  const ledgerIndex = new Map<string, LedgerRef>();
  for (const t of transferRows) {
    ledgerIndex.set(t.bank_reference, {
      transferId: t.transfer_id,
      reference: t.bank_reference,
      amountPaise: BigInt(t.amount_paise),
      status: t.status,
    });
  }

  const seen = new Set<string>();
  const items: ReconItemResult[] = [];
  const counts = {
    matched: 0,
    amountMismatch: 0,
    statusMismatch: 0,
    duplicate: 0,
    missingInLedger: 0,
    missingInBank: 0,
  };

  // 2. Iterate each bank row
  for (const b of bankRows) {
    const ref = b.reference;

    // Check duplicate
    if (seen.has(ref)) {
      counts.duplicate++;
      items.push({
        reference: ref,
        class: 'DUPLICATE',
        ledgerAmount: null,
        bankAmount: b.amountPaise,
        ledgerStatus: null,
        bankStatus: b.status,
        resolution: 'AUTO_RESOLVED', // extra duplicate row rejected
      });
      continue;
    }

    seen.add(ref);

    const ledger = ledgerIndex.get(ref);

    // Missing in ledger
    if (!ledger) {
      counts.missingInLedger++;
      items.push({
        reference: ref,
        class: 'MISSING_IN_LEDGER',
        ledgerAmount: null,
        bankAmount: b.amountPaise,
        ledgerStatus: null,
        bankStatus: b.status,
        resolution: 'EXCEPTION', // requires two-person approval
      });
      continue;
    }

    // Amount mismatch
    if (ledger.amountPaise !== b.amountPaise) {
      counts.amountMismatch++;
      items.push({
        reference: ref,
        class: 'AMOUNT_MISMATCH',
        ledgerAmount: ledger.amountPaise,
        bankAmount: b.amountPaise,
        ledgerStatus: ledger.status,
        bankStatus: b.status,
        resolution: 'EXCEPTION', // NEVER auto-fixed
        transferId: ledger.transferId,
      });
      continue;
    }

    // Status comparison (normalize bank status: 'SUCCESS' -> 'COMPLETED')
    const normalizedBankStatus = b.status === 'SUCCESS' ? 'COMPLETED' : b.status;
    const statusesMatch = ledger.status === normalizedBankStatus;

    if (!statusesMatch) {
      counts.statusMismatch++;
      // Auto-resolve if ledger is PENDING and bank says SUCCESS/COMPLETED
      const canAutoResolve = ledger.status === 'PENDING' && normalizedBankStatus === 'COMPLETED';

      items.push({
        reference: ref,
        class: 'STATUS_MISMATCH',
        ledgerAmount: ledger.amountPaise,
        bankAmount: b.amountPaise,
        ledgerStatus: ledger.status,
        bankStatus: b.status,
        resolution: canAutoResolve ? 'AUTO_RESOLVED' : 'EXCEPTION',
        transferId: ledger.transferId,
      });
      continue;
    }

    // MATCHED
    counts.matched++;
    items.push({
      reference: ref,
      class: 'MATCHED',
      ledgerAmount: ledger.amountPaise,
      bankAmount: b.amountPaise,
      ledgerStatus: ledger.status,
      bankStatus: b.status,
      resolution: 'NONE',
      transferId: ledger.transferId,
    });
  }

  // 3. Every ledger reference not in seen -> MISSING_IN_BANK
  // Only check ledger references that were active or in the tested set
  for (const [ref, ledger] of ledgerIndex.entries()) {
    if (!seen.has(ref)) {
      counts.missingInBank++;
      items.push({
        reference: ref,
        class: 'MISSING_IN_BANK',
        ledgerAmount: ledger.amountPaise,
        bankAmount: null,
        ledgerStatus: ledger.status,
        bankStatus: null,
        resolution: ledger.status === 'PENDING' ? 'PENDING_STATUS_CHECK' : 'EXCEPTION',
        transferId: ledger.transferId,
      });
    }
  }

  const finishedAt = new Date().toISOString();
  const totalBank = bankRows.length;
  const totalLedger = ledgerIndex.size;
  const matchRate = totalBank > 0 ? Number(((counts.matched / totalBank) * 100).toFixed(1)) : 0;

  // 4. Save reconciliation run in DB
  await pool.query(
    `INSERT INTO reconciliation_runs
       (id, file_id, started_at, finished_at, total_ledger, total_bank, matched, match_rate, triggered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [runId, fileId || null, startedAt, finishedAt, totalLedger, totalBank, counts.matched, matchRate, triggeredBy]
  );

  let exceptionsCount = 0;

  // 5. Insert reconciliation items and exceptions
  for (const item of items) {
    const itemId = uuidv4();
    await pool.query(
      `INSERT INTO reconciliation_items
         (id, run_id, reference, class, ledger_amount, bank_amount, ledger_status, bank_status, resolution)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        itemId,
        runId,
        item.reference,
        item.class,
        item.ledgerAmount ? item.ledgerAmount.toString() : null,
        item.bankAmount ? item.bankAmount.toString() : null,
        item.ledgerStatus,
        item.bankStatus,
        item.resolution,
      ]
    );

    // Auto-resolve safe status mismatch if ledger was PENDING and bank confirmed
    if (item.class === 'STATUS_MISMATCH' && item.resolution === 'AUTO_RESOLVED' && item.transferId) {
      try {
        await completeExternalTransfer(item.transferId, item.reference);
      } catch (err) {
        console.error('[Recon] Error auto-resolving transfer', item.transferId, err);
      }
    }

    // If item is an EXCEPTION, insert into exceptions table
    if (item.resolution === 'EXCEPTION') {
      exceptionsCount++;
      await pool.query(
        `INSERT INTO exceptions (id, item_id, status)
         VALUES ($1, $2, 'OPEN')`,
        [uuidv4(), itemId]
      );
    }
  }

  return {
    runId,
    startedAt,
    finishedAt,
    totalLedger,
    totalBank,
    matched: counts.matched,
    matchRate,
    counts,
    items,
    exceptionsCount,
  };
}
