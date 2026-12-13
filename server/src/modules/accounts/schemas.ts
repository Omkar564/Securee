import { z } from 'zod';

// ── Account Schemas ──────────────────────────────────────────────────────────

export const openAccountSchema = z.object({
  body: z.object({
    type: z.literal('CUSTOMER', {
      required_error: 'Account type is required',
      invalid_type_error: 'Only CUSTOMER accounts can be opened',
    }),
  }),
});

export const updateAccountStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid account ID'),
  }),
  body: z.object({
    status: z.enum(['ACTIVE', 'FROZEN', 'CLOSED'], {
      required_error: 'Status is required',
      invalid_type_error: 'Status must be ACTIVE, FROZEN, or CLOSED',
    }),
  }),
});

export const getAccountByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid account ID'),
  }),
});

// ── Statement Schemas ────────────────────────────────────────────────────────

export const statementQuerySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid account ID'),
  }),
  query: z.object({
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD')
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD')
      .optional(),
    type: z.enum(['DEBIT', 'CREDIT']).optional(),
    page: z
      .string()
      .optional()
      .default('1')
      .transform((v) => parseInt(v, 10))
      .pipe(z.number().int().positive('Page must be a positive integer')),
    limit: z
      .string()
      .optional()
      .default('50')
      .transform((v) => parseInt(v, 10))
      .pipe(z.number().int().min(1).max(200, 'Limit max is 200')),
  }),
});

export const statementExportQuerySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid account ID'),
  }),
  query: z.object({
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD')
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD')
      .optional(),
    type: z.enum(['DEBIT', 'CREDIT']).optional(),
  }),
});

// ── Beneficiary Schemas ──────────────────────────────────────────────────────

export const addBeneficiarySchema = z.object({
  body: z.object({
    name: z
      .string()
      .min(1, 'Beneficiary name is required')
      .max(100, 'Beneficiary name is too long')
      .trim(),
    accountNumber: z
      .string()
      .min(8, 'Account number must be at least 8 digits')
      .max(18, 'Account number is too long')
      .regex(/^\d+$/, 'Account number must contain only digits'),
    bankName: z
      .string()
      .min(1, 'Bank name is required')
      .max(100, 'Bank name is too long')
      .trim(),
    ifsc: z
      .string()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC code format')
      .transform((v) => v.toUpperCase()),
  }),
});

export const deleteBeneficiarySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid beneficiary ID'),
  }),
});

// ── Ledger Schemas ───────────────────────────────────────────────────────────

export const ledgerEntriesQuerySchema = z.object({
  query: z.object({
    accountId: z.string().uuid('Invalid account ID').optional(),
    transferId: z.string().uuid('Invalid transfer ID').optional(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD')
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD')
      .optional(),
    isReversal: z
      .string()
      .optional()
      .transform((v) => (v === 'true' ? true : v === 'false' ? false : undefined)),
    page: z
      .string()
      .optional()
      .default('1')
      .transform((v) => parseInt(v, 10))
      .pipe(z.number().int().positive('Page must be a positive integer')),
    limit: z
      .string()
      .optional()
      .default('50')
      .transform((v) => parseInt(v, 10))
      .pipe(z.number().int().min(1).max(200, 'Limit max is 200')),
  }),
});
