import { z } from 'zod';

// ── Transfer creation ──────────────────────────────────────────────────────────

export const createTransferSchema = z
  .object({
    sourceAccountId: z.string().uuid(),
    mode: z.enum(['INTERNAL', 'IMPS', 'NEFT']),
    destinationAccountId: z.string().min(5).max(40).optional(),
    externalAccountNumber: z
      .string()
      .min(9)
      .max(18)
      .regex(/^\d+$/, 'Account number must be numeric')
      .optional(),
    externalIfsc: z
      .string()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Invalid IFSC format')
      .optional(),
    amountPaise: z.union([
      z.number().int('Amount must be an integer (paise)').positive('Amount must be positive'),
      z.string().regex(/^\d+$/).transform((v) => parseInt(v, 10)),
    ]),
    otp: z.string().length(6).regex(/^\d+$/).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'INTERNAL') {
      if (!data.destinationAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['destinationAccountId'],
          message: 'destinationAccountId is required for INTERNAL transfers',
        });
      }
      if (data.sourceAccountId === data.destinationAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['destinationAccountId'],
          message: 'Source and destination accounts must differ',
        });
      }
    }

    if (data.mode === 'IMPS' || data.mode === 'NEFT') {
      if (!data.externalAccountNumber) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['externalAccountNumber'],
          message: `externalAccountNumber is required for ${data.mode} transfers`,
        });
      }
      if (!data.externalIfsc) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['externalIfsc'],
          message: `externalIfsc is required for ${data.mode} transfers`,
        });
      }
    }
  });

export type CreateTransferInput = z.infer<typeof createTransferSchema>;

// ── Transfer list filters ──────────────────────────────────────────────────────

export const transferFiltersSchema = z.object({
  status: z
    .enum(['INITIATED', 'VALIDATED', 'PENDING', 'COMPLETED', 'FAILED', 'REVERSED', 'REVIEW'])
    .optional(),
  mode: z.enum(['INTERNAL', 'IMPS', 'NEFT']).optional(),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
    .optional(),
  accountId: z.string().uuid().optional(),
  page: z
    .string()
    .optional()
    .transform((v) => (v ? parseInt(v, 10) : 1))
    .pipe(z.number().int().positive()),
  limit: z
    .string()
    .optional()
    .transform((v) => (v ? parseInt(v, 10) : 20))
    .pipe(z.number().int().min(1).max(100)),
});

export type TransferFilters = z.infer<typeof transferFiltersSchema>;

// ── Transfer detail param ──────────────────────────────────────────────────────

export const transferIdParamSchema = z.object({
  id: z.string().uuid(),
});

// ── Retry transfer ─────────────────────────────────────────────────────────────

export const retryTransferSchema = z.object({
  id: z.string().uuid(),
});

// ── Daily usage param ──────────────────────────────────────────────────────────

export const dailyUsageParamSchema = z.object({
  accountId: z.string().uuid(),
});
