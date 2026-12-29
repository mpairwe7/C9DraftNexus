import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ThemePalette } from "../design/tokens.ts";
import { useThemePalette } from "../store/uiStore.ts";

export interface MomentumChartProps {
  points: Array<{ step: string; label: string; bluePct: number }>;
  blueTeamId: string;
}

export interface ScoreChartProps {
  data: Array<{ score: string; pct: number }>;
}

export interface PresenceChartProps {
  data: Array<{ name: string; pickPct: number; banPct: number }>;
}

function tooltipStyle(palette: ThemePalette) {
  return {
    backgroundColor: palette.panel,
    border: `1px solid ${palette.lineStrong}`,
    borderRadius: "6px",
    fontSize: "12px",
    color: palette.ink,
  };
}

export function MomentumChart({ points, blueTeamId }: MomentumChartProps) {
  const palette = useThemePalette();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={points} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
        <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="step" tick={{ fill: palette.chartAxis, fontSize: 10 }} />
        <YAxis domain={[5, 95]} tick={{ fill: palette.chartAxis, fontSize: 10 }} unit="%" />
        <ReferenceLine y={50} stroke={palette.chartRef} strokeDasharray="4 4" />
        <Tooltip
          contentStyle={tooltipStyle(palette)}
          formatter={(value: unknown) => [
            value !== undefined && value !== null ? `${String(value)}%` : "—",
            `${blueTeamId} Blue WR`,
          ]}
          labelFormatter={(_label: unknown, payload: readonly { payload?: { label?: string } }[]) =>
            payload?.[0]?.payload?.label ?? ""
          }
        />
        <Area
          type="monotone"
          dataKey="bluePct"
          stroke={palette.c9}
          strokeWidth={2}
          fill={palette.c9}
          fillOpacity={0.14}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ScoreChart({ data }: ScoreChartProps) {
  const palette = useThemePalette();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
        <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="score" tick={{ fill: palette.chartAxis, fontSize: 11 }} />
        <YAxis tick={{ fill: palette.chartAxis, fontSize: 10 }} unit="%" />
        <Tooltip contentStyle={tooltipStyle(palette)} />
        <Bar dataKey="pct" name="Probability %" fill={palette.c9} radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PresenceChart({ data }: PresenceChartProps) {
  const palette = useThemePalette();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid stroke={palette.chartGrid} strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fill: palette.chartAxis, fontSize: 10 }}
          interval={0}
          angle={-20}
          textAnchor="end"
          height={42}
        />
        <YAxis tick={{ fill: palette.chartAxis, fontSize: 10 }} />
        <Tooltip contentStyle={tooltipStyle(palette)} />
        <Bar dataKey="pickPct" name="Pick %" fill={palette.c9} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        <Bar dataKey="banPct" name="Ban %" fill={palette.redSide} radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
