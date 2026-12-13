import React, { useEffect, useRef, useState } from 'react';
import { formatPaise } from '../lib/money';

interface CountUpAmountProps {
  paise: bigint | string | number;
  className?: string;
}

export const CountUpAmount: React.FC<CountUpAmountProps> = ({ paise, className }) => {
  const target = typeof paise === 'bigint' ? Number(paise) : Number(paise || 0);
  const [displayVal, setDisplayVal] = useState<number>(target);
  const prevRef = useRef<number>(target);

  useEffect(() => {
    const start = prevRef.current;
    const end = target;
    if (start === end) return;

    const duration = 450;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplayVal(Math.round(start + (end - start) * eased));
      if (elapsed < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevRef.current = end;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target]);

  return <span className={className}>{formatPaise(displayVal)}</span>;
};
