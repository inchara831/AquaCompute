interface TrendBucket {
  timestamp: string;
  cpu_utilization_pct: number;
  estimated_water_liters: number;
}

interface TrendChartProps {
  buckets: TrendBucket[];
  periodLabel: string;
}

export function TrendChart({ buckets, periodLabel }: TrendChartProps) {
  if (buckets.length === 0) {
    return (
      <p className="muted">
        No trend readings are available for {periodLabel.toLowerCase()} yet.
      </p>
    );
  }

  const recent = buckets.slice(-24);
  const maxWater = Math.max(...recent.map((b) => b.estimated_water_liters), 0.000001);
  const width = 680;
  const height = 160;
  const padBottom = 26;
  const chartHeight = height - padBottom - 12;
  const barGap = 4;
  const barWidth = Math.max(8, Math.floor((width - 20) / recent.length) - barGap);

  return (
    <div className="trend-wrap">
      <div className="card-header" style={{ marginBottom: 6 }}>
        <strong>Estimated Water Trend ({periodLabel})</strong>
        <span className="badge badge-estimate">Calculated Estimate</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label="Estimated water footprint trend over time"
      >
        {recent.map((bucket, idx) => {
          const barHeight = Math.max(
            4,
            (bucket.estimated_water_liters / maxWater) * chartHeight
          );
          const x = 10 + idx * (barWidth + barGap);
          const y = chartHeight - barHeight + 10;
          const timeStr = new Date(bucket.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <g key={bucket.timestamp}>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={3}
                fill="#064E3B"
                opacity={0.88}
              >
                <title>
                  {`${new Date(bucket.timestamp).toLocaleString()} — ${bucket.estimated_water_liters.toFixed(
                    5
                  )} L (${bucket.cpu_utilization_pct.toFixed(1)}% CPU)`}
                </title>
              </rect>
              {(idx === 0 || idx === recent.length - 1 || idx === Math.floor(recent.length / 2)) && (
                <text
                  x={x + barWidth / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#466157"
                >
                  {timeStr}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="muted">
        Each bar shows estimated cooling water (up to {maxWater.toFixed(5)} L per interval) derived
        from CloudWatch CPU activity.
      </div>
    </div>
  );
}
