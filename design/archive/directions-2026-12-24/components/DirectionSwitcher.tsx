// The design-review switcher: shown only in review builds (see direction.ts), never in releases,
// and hidden while screenshots and recordings are taken (?shots).
import { directionNames, directions, shooting, type Direction } from './direction';

export function DirectionSwitcher({ direction, choose }: { direction: Direction; choose: (next: Direction) => void }) {
  if (shooting) return null;
  return (
    <div className="review-switch" role="group" aria-label="Design direction (review build)">
      <span>Design</span>
      {directions.map((name) => (
        <button key={name} aria-pressed={direction === name} title={directionNames[name]} onClick={() => choose(name)}>
          {name === 'baseline' ? 'Current' : name.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
