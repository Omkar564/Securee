import React from 'react';
import { cn } from '../lib/utils';

export type BadgeVariant = 
  | 'COMPLETED' 
  | 'PENDING' 
  | 'FAILED' 
  | 'REVERSED' 
  | 'REVIEW' 
  | 'ACTIVE' 
  | 'FROZEN' 
  | 'CLOSED' 
  | 'MATCHED'
  | 'MISMATCH'
  | 'DUPLICATE'
  | 'MISSING'
  | 'neutral'
  | 'primary';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant | string;
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({ 
  children, 
  variant = 'neutral', 
  dot = false, 
  className, 
  ...props 
}) => {
  let style = 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  let dotColor = 'bg-slate-400';
  let isPending = false;

  switch (variant?.toUpperCase()) {
    case 'COMPLETED':
    case 'ACTIVE':
    case 'VERIFIED':
    case 'MATCHED':
    case 'CLOSED':
      style = 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60';
      dotColor = 'bg-emerald-500';
      break;
    case 'VALIDATED':
    case 'HALF_OPEN':
      style = 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800/60';
      dotColor = 'bg-blue-500';
      break;
    case 'PENDING':
    case 'PROPOSED':
    case 'SLOW':
      style = 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60';
      dotColor = 'bg-amber-500';
      isPending = true;
      break;
    case 'FAILED':
    case 'REJECTED':
    case 'FROZEN':
    case 'OPEN':
      style = 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60';
      dotColor = 'bg-rose-500';
      break;
    case 'REVERSED':
    case 'DUPLICATE':
    case 'AMOUNT_MISMATCH':
    case 'STATUS_MISMATCH':
    case 'MISSING_IN_BANK':
    case 'MISSING_IN_LEDGER':
      style = 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-800/60';
      dotColor = 'bg-purple-500';
      break;
    case 'REVIEW':
    case 'EXCEPTION':
      style = 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-400 dark:border-orange-800/60';
      dotColor = 'bg-orange-500';
      break;
    case 'PRIMARY':
    case 'CUSTOMER':
    case 'TELLER':
    case 'ADMIN':
      style = 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-400 dark:border-indigo-800/60';
      dotColor = 'bg-indigo-500';
      break;
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-all',
        style,
        className
      )}
      {...props}
    >
      {(dot || isPending) && (
        <span className="relative flex h-2 w-2">
          {isPending && (
            <span className={cn('animate-ping absolute inline-flex h-full w-full rounded-full opacity-75', dotColor)} />
          )}
          <span className={cn('relative inline-flex rounded-full h-2 w-2', dotColor)} />
        </span>
      )}
      {children || variant}
    </span>
  );
};
