/**
 * A small decorative sketch for the landing page. The strokes draw themselves
 * once on load (see `.sketch-stroke` in globals.css; disabled for reduced motion).
 */
export function BoardPreview() {
  const stroke = (delay: number) => ({ "--delay": `${delay}s` }) as React.CSSProperties;

  return (
    <svg
      viewBox="0 0 480 360"
      role="img"
      aria-label="A rectangle, a circle and a freehand arrow sketched on a chalkboard"
      className="w-full rounded-xl border border-border"
    >
      <defs>
        <pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <rect x="11" y="11" width="1.6" height="1.6" fill="#f0ede6" opacity="0.14" />
        </pattern>
      </defs>
      <rect width="480" height="360" fill="#1b2220" />
      <rect width="480" height="360" fill="url(#dots)" />

      <g fill="none" stroke="#f0ede6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <rect className="sketch-stroke" pathLength={1} style={stroke(0.2)} x="48" y="64" width="150" height="96" rx="4" />
        <circle className="sketch-stroke" pathLength={1} style={stroke(1.1)} cx="372" cy="226" r="62" />
        <path
          className="sketch-stroke"
          pathLength={1}
          style={stroke(2)}
          d="M200 118 C 252 96, 292 120, 318 160 S 352 188, 368 150"
        />
        <path className="sketch-stroke" pathLength={1} style={stroke(3)} d="M352 142 L368 150 L376 132" />
        <path
          className="sketch-stroke"
          pathLength={1}
          style={stroke(3.4)}
          d="M70 268 C 90 244, 110 292, 130 268 S 170 244, 190 268 S 230 292, 250 268"
          stroke="#f4d35e"
        />
      </g>
    </svg>
  );
}
