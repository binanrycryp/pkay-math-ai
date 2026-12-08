import { useMemo } from "react";

export interface PlotSpec {
  expr: string;
  xmin: number;
  xmax: number;
  points: [number, number][];
}

/** Lightweight inline SVG plot — no chart dependency, prints and scales cleanly. */
export function PlotView({ spec }: { spec: PlotSpec }) {
  const W = 460;
  const H = 260;
  const pad = 30;

  const geom = useMemo(() => {
    const xs = spec.points.map((p) => p[0]);
    const ys = spec.points.map((p) => p[1]);
    let ymin = Math.min(...ys, 0);
    let ymax = Math.max(...ys, 0);
    if (!Number.isFinite(ymin) || !Number.isFinite(ymax)) {
      ymin = -1;
      ymax = 1;
    }
    if (ymax - ymin < 1e-9) {
      ymax += 1;
      ymin -= 1;
    }
    const xmin = xs.length ? Math.min(...xs) : spec.xmin;
    const xmax = xs.length ? Math.max(...xs) : spec.xmax;
    const sx = (x: number) => pad + ((x - xmin) / (xmax - xmin || 1)) * (W - 2 * pad);
    const sy = (y: number) => H - pad - ((y - ymin) / (ymax - ymin)) * (H - 2 * pad);
    const path = spec.points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`).join(" ");
    return { sx, sy, path, xmin, xmax, ymin, ymax };
  }, [spec]);

  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`ក្រាបនៃ ${spec.expr}`}>
        <rect x="0" y="0" width={W} height={H} fill="#212121" />
        <g stroke="#40414F" strokeWidth="1">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={`h${f}`} x1={pad} x2={W - pad} y1={pad + f * (H - 2 * pad)} y2={pad + f * (H - 2 * pad)} />
          ))}
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={`v${f}`} y1={pad} y2={H - pad} x1={pad + f * (W - 2 * pad)} x2={pad + f * (W - 2 * pad)} />
          ))}
        </g>
        {/* axes */}
        <line x1={pad} x2={W - pad} y1={geom.sy(0)} y2={geom.sy(0)} stroke="#B4B4B4" strokeOpacity="0.55" strokeWidth="1.2" />
        <line x1={geom.sx(0)} x2={geom.sx(0)} y1={pad} y2={H - pad} stroke="#B4B4B4" strokeOpacity="0.55" strokeWidth="1.2" />
        <path d={geom.path} fill="none" stroke="#ECECEC" strokeWidth="2.4" strokeLinecap="round" />
        <g fill="#B4B4B4" fontSize="10.5" fontFamily="ui-sans-serif, system-ui, sans-serif">
          <text x={W - pad - 18} y={geom.sy(0) - 6}>x</text>
          <text x={geom.sx(0) + 6} y={pad + 10}>y</text>
          <text x={pad} y={H - 8}>{geom.xmin.toFixed(1)}</text>
          <text x={W - pad - 26} y={H - 8}>{geom.xmax.toFixed(1)}</text>
        </g>
      </svg>
      <figcaption style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
        <code>{spec.expr}</code> · x ∈ [{geom.xmin.toFixed(2)}, {geom.xmax.toFixed(2)}]
      </figcaption>
    </figure>
  );
}
