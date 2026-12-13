/**
 * Formats a paise amount (as BigInt, number, or string) into Indian Rupees (INR)
 * formatted as ₹1,23,456.00 using Intl.NumberFormat('en-IN')
 */
export function formatPaise(paise: bigint | number | string | undefined | null): string {
  if (paise === undefined || paise === null) return '₹0.00';
  
  const paiseBigInt = typeof paise === 'bigint' ? paise : BigInt(Math.round(Number(paise)));
  const isNegative = paiseBigInt < 0n;
  const absPaise = isNegative ? -paiseBigInt : paiseBigInt;
  
  const rupees = absPaise / 100n;
  const remainder = absPaise % 100n;
  
  const formattedRupees = new Intl.NumberFormat('en-IN').format(rupees);
  const formattedPaise = remainder.toString().padStart(2, '0');
  
  return `${isNegative ? '-' : ''}₹${formattedRupees}.${formattedPaise}`;
}

/**
 * Converts a rupee input string/number (e.g. "1250.75" or 500) into integer paise as BigInt.
 */
export function rupeesToPaise(rupees: string | number): bigint {
  if (typeof rupees === 'number') {
    rupees = rupees.toString();
  }
  const clean = rupees.trim().replace(/,/g, '');
  if (!clean || isNaN(Number(clean))) return 0n;
  
  const parts = clean.split('.');
  const whole = BigInt(parts[0] || '0');
  let fractionStr = (parts[1] || '').slice(0, 2).padEnd(2, '0');
  const fraction = BigInt(fractionStr);
  
  return whole * 100n + fraction;
}

/**
 * Parses paise back to decimal number for input display if needed
 */
export function paiseToRupeesDecimal(paise: bigint | number | string): string {
  const p = typeof paise === 'bigint' ? paise : BigInt(paise);
  const rupees = p / 100n;
  const rem = (p % 100n).toString().padStart(2, '0');
  return `${rupees}.${rem}`;
}
