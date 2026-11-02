import React from 'react';

interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  color?: string;
  isPositive?: boolean;
  className?: string;
}

/**
 * High-performance SVG Sparkline for compact 7-day or intraday trend micro-charts.
 * Fits seamlessly directly inside table cells without performance overhead.
 */
export const Sparkline: React.FC<SparklineProps> = ({
  data,
  width = 64,
  height = 20,
  color,
  isPositive,
  className = '',
}) => {
  if (!data || data.length < 2) {
    return (
      <div
        style={{ width, height }}
        className={`flex items-center justify-center text-[9px] text-zinc-600 ${className}`}
      >
        —
      </div>
    );
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min === 0 ? 1 : max - min;
  const paddingY = 2;
  const usableHeight = height - paddingY * 2;

  const points = data.map((val, idx) => {
    const x = (idx / (data.length - 1)) * width;
    // Invert y because SVG y=0 is top
    const y = paddingY + usableHeight - ((val - min) / range) * usableHeight;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pointsString = points.join(' ');
  const firstVal = data[0];
  const lastVal = data[data.length - 1];
  const positive = isPositive !== undefined ? isPositive : lastVal >= firstVal;

  const strokeColor = color || (positive ? '#10b981' : '#f43f5e'); // emerald-500 or rose-500
  const fillColor = positive ? 'rgba(16, 185, 129, 0.15)' : 'rgba(244, 63, 94, 0.15)';

  // Area under curve for subtle gradient feel
  const areaPoints = `0,${height} ${pointsString} ${width},${height}`;

  return (
    <svg
      width={width}
      height={height}
      className={`overflow-visible shrink-0 ${className}`}
      viewBox={`0 0 ${width} ${height}`}
    >
      <polygon points={areaPoints} fill={fillColor} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pointsString}
      />
      {/* End point dot */}
      {points.length > 0 && (
        <circle
          cx={points[points.length - 1].split(',')[0]}
          cy={points[points.length - 1].split(',')[1]}
          r="1.8"
          fill={strokeColor}
        />
      )}
    </svg>
  );
};

/**
 * Deterministic helper generating 7 data points representing the 7-day trend
 * for a stock based on current price, daily change, and ticker seed.
 */
export function generateSparklinePoints(
  currentPrice: number,
  changeDayPct: number,
  seedStr: string
): number[] {
  if (!currentPrice || currentPrice <= 0) return [];
  const points: number[] = [0, 0, 0, 0, 0, 0, currentPrice];
  const safeChange = isNaN(changeDayPct) ? 0 : changeDayPct;
  const day1Price = currentPrice / (1 + safeChange / 100);
  points[5] = day1Price;

  let hash = 0;
  for (let i = 0; i < (seedStr || 'stock').length; i++) {
    hash = (hash << 5) - hash + (seedStr || 'stock').charCodeAt(i);
    hash |= 0;
  }

  const dailyVol = Math.max(0.008, Math.min(0.035, (Math.abs(safeChange) / 100) * 0.8 || 0.015));

  let prev = day1Price;
  for (let i = 4; i >= 0; i--) {
    const pseudoRand = ((Math.sin(hash + i * 19.3) + 1) / 2 - 0.5) * 2;
    const trendDrift = (safeChange > 0 ? -0.2 : 0.2) * dailyVol;
    prev = prev * (1 + pseudoRand * dailyVol + trendDrift);
    points[i] = Number(prev.toFixed(2));
  }
  return points;
}

export default Sparkline;
