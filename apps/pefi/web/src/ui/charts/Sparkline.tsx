// A line as small as a word, for a row in a list: how an account went over its last months.
import { linePath } from "./path.ts";
import { type Point, thin } from "./points.ts";
import { linear } from "./scale.ts";

export interface SparklineProps {
  /** Oldest first. */
  points: readonly Point[];
  /** In pixels. 96 by 28 without them. */
  width?: number;
  height?: number;
  /** What it shows, for screen readers. Without it they pass over it, as the row says the amount. */
  label?: string;
}

const PAD = 3.5;

export function Sparkline(props: SparklineProps) {
  const { width = 96, height = 28, label } = props;
  const [first, last] = [props.points[0], props.points.at(-1)];
  const named = label ? ({ role: "img", "aria-label": label } as const) : ({ "aria-hidden": "true" } as const);
  if (!first || !last) return <svg class="chart-spark" width={width} height={height} {...named} />;
  const points = thin(props.points, first.day, last.day, width);
  const values = points.map((p) => p.value);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const x = linear(first.day, last.day, PAD, width - PAD);
  // A flat line is in the middle.
  const y = min === max ? () => height / 2 : linear(min, max, height - PAD, PAD);
  const xs = points.map((p) => (first.day === last.day ? width - PAD : x(p.day)));
  const ys = points.map((p) => y(p.value));
  return (
    <svg class="chart-spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} {...named}>
      {min < 0 && max > 0 && <line class="chart-spark-zero" x1={PAD} x2={width - PAD} y1={y(0)} y2={y(0)} />}
      <path d={linePath(xs, ys)} />
      <circle cx={xs.at(-1)} cy={ys.at(-1)} r={2.5} />
    </svg>
  );
}
