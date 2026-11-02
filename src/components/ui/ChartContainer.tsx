import React, { useLayoutEffect, useRef, useState } from 'react';
import { ResponsiveContainer } from 'recharts';
import { cn } from '@/src/lib/utils';

interface ChartContainerProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Drop-in wrapper around Recharts ResponsiveContainer that measures positive pixel
 * dimensions before mounting the chart, preventing Recharts v3 initial (-1 x -1)
 * console warnings under React 19 StrictMode and animated containers.
 */
export function ChartContainer({ children, className }: ChartContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (w: number, h: number) => {
      const nextWidth = Math.floor(w);
      const nextHeight = Math.floor(h);
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };

    updateSize(el.clientWidth, el.clientHeight);

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className={cn('relative w-full h-full min-w-0', className)}>
      {size.width > 0 && size.height > 0 && (
        <div className="absolute inset-0">
          <ResponsiveContainer width={size.width} height={size.height}>
            {children}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export default ChartContainer;
