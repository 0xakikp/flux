// The two controls Settings builds itself: a typed limit and a number from a range.
import { useState } from 'react';
import type { ControlIds } from './settingRows';

/** A limit typed as 500K, 1.5M or off; sent when the field loses focus or Enter is pressed. */
export function RateField({ value, save, ids }: { value: string; save(text: string): Promise<boolean>; ids: ControlIds }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // The engine's answer replaces what was typed.
  if (value !== shown) {
    setShown(value);
    setText(value);
  }
  const commit = () => {
    if (text.trim() !== value) void save(text);
  };
  return (
    <input
      {...ids}
      className="setting-input"
      value={text}
      placeholder="off"
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape' && text !== value) {
          e.stopPropagation();
          setText(value);
        }
      }}
    />
  );
}

export function Range({
  value,
  range,
  disabled,
  save,
  ids,
}: {
  value: number;
  range: [number, number];
  disabled: boolean;
  save(value: number): void;
  ids: ControlIds;
}) {
  const options = Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i);
  // A variable may set a value outside the range the app offers.
  if (!options.includes(value)) options.push(value);
  return (
    <select {...ids} className="setting-select" value={value} disabled={disabled} onChange={(e) => save(Number(e.target.value))}>
      {options.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
}
