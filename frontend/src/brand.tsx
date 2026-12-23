// The FLUX mark and wordmark. Paths come from brand/source (see brand/scripts/geometry.mjs);
// keep them in sync when the geometry changes. The outer lane takes the text colour and the
// inner lane the accent, so both follow the active theme.
const outer = 'M10 54V40A30.5 30.5 0 0 1 40.5 9.5H54V18.5H40.5A21.5 21.5 0 0 0 19 40V54Z';
const inner = 'M25 46V40A15.5 15.5 0 0 1 40.5 24.5H48V33.5H40.5A6.5 6.5 0 0 0 34 40V46Z';
const letters = [
  'M0 40V16A16 16 0 0 1 16 0H26V7H16A9 9 0 0 0 7 16V40Z',
  'M7 17H22V24H7Z',
  'M34 0H41V24A9 9 0 0 0 50 33H60V40H50A16 16 0 0 1 34 24Z',
  'M69 0H76V25A8 8 0 0 0 92 25V0H99V25A15 15 0 0 1 69 25Z',
  'M108 0H116.545L136 40H127.455Z',
  'M136 0H127.455L108 40H116.545Z',
];

export function FluxMark({ size = 18, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={'flux-mark ' + className} width={size} height={size} viewBox="9 9 46 46" aria-hidden="true">
      <path className="lane-outer" d={outer} />
      <path className="lane-inner" d={inner} />
    </svg>
  );
}

export function FluxWordmark({ height = 10 }: { height?: number }) {
  return (
    <svg className="flux-wordmark" height={height} viewBox="0 0 136 40" role="img" aria-label="FLUX">
      {letters.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
