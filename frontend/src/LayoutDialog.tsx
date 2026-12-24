import { useId, useState } from 'react';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import { ChevronUp, ChevronDown, PanelsTopLeft, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { isTauri } from './api';
import { themes, type Theme } from './theme';
import {
  chartNames,
  columnNames,
  densities,
  densityOf,
  listFontRange,
  rowHeightRange,
  type Density,
  type InspectorDock,
  type Layout,
  type ChangeLayout,
  type Presentation,
} from './layout';

function OrderList<K extends string>({
  order,
  names,
  hidden,
  update,
  hide,
  required,
}: {
  order: K[];
  names: Record<K, string>;
  hidden: K[];
  update: (order: K[]) => void;
  hide: (keys: K[]) => void;
  required?: K;
}) {
  const swap = (i: number, j: number) => {
    const next = order.slice();
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };
  return (
    <ul className="layout-order">
      {order.map((key, i) => (
        <li key={key}>
          <label>
            <input
              type="checkbox"
              checked={!hidden.includes(key)}
              disabled={key === required}
              onChange={(e) =>
                hide(e.target.checked ? hidden.filter((k) => k !== key) : [...hidden, key])
              }
            />
            {names[key]}
          </label>

          <button
            className="icon-btn"
            aria-label={'Move ' + names[key] + ' earlier'}
            disabled={i === 0}
            onClick={() => swap(i, i - 1)}
          >
            <ChevronUp size={14} />
          </button>
          <button
            className="icon-btn"
            aria-label={'Move ' + names[key] + ' later'}
            disabled={i === order.length - 1}
            onClick={() => swap(i, i + 1)}
          >
            <ChevronDown size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}
function Slider({
  name,
  value,
  min,
  max,
  step = 1,
  unit = 'px',
  set,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  set: (v: number) => void;
}) {
  return (
    <label className="layout-slider">
      <span>{name}</span>
      <output>
        {value}
        {unit}
      </output>
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  );
}
const layoutTabs = ['Appearance', 'Queue', 'Charts', 'Inspector', 'Status bar', 'Window'] as const;

/** A few named choices as a radio group (the segmented control). */
function Choice<T extends string>({
  label,
  options,
  value,
  set,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  set: (value: T) => void;
}) {
  return (
    <div className="layout-density">
      <span>{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([id, name]) => (
          <button key={id} role="radio" aria-checked={value === id} onClick={() => set(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
const presentationChoices = [
  ['flow', 'Flow'],
  ['table', 'Table'],
] as const satisfies readonly (readonly [Presentation, string])[];
const dockChoices = [
  ['right', 'Right'],
  ['bottom', 'Bottom'],
  ['collapsed', 'One line'],
] as const satisfies readonly (readonly [InspectorDock, string])[];

export function LayoutDialog({
  layout,
  change,
  reset,
  close,
  paneHeight,
  maxPane,
  chartHeight,
  maxChart,
  padding,
  maxPadding,
  theme,
  setTheme,
}: {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  layout: Layout;
  change: ChangeLayout;
  reset: () => void;
  close: () => void;
  paneHeight: number;
  maxPane: number;
  chartHeight: number;
  maxChart: number;
  padding: number;
  maxPadding: number;
}) {
  const [tab, setTab] = useState<(typeof layoutTabs)[number]>('Appearance');
  const tabs = useId();
  // The sections are a column beside the options, as in Settings.
  return (
    <Modal
      title="Appearance and layout"
      icon={<PanelsTopLeft size={18} />}
      onClose={close}
      dismissable
      className="xd-dialog xd-layout"
      subtitle="Changes apply as you make them and are kept on this device."
    >
      <TabList
        id={tabs}
        className="layout-tabs"
        label="Layout sections"
        tabs={layoutTabs}
        selected={tab}
        select={setTab}
        vertical
      />
      <div {...tabPanel(tabs, tab)} className="layout-options">
        {tab === 'Appearance' && (
          <ThemePicker theme={theme} setTheme={setTheme} />
        )}
        {tab === 'Window' && (
          <>
            <label className="layout-check">
              <input
                type="checkbox"
                checked={layout.fullWidth}
                onChange={(e) => change({ fullWidth: e.target.checked })}
              />
              Media Studio uses the full window width
            </label>
            <Slider
              name="Media Studio side margins"
              min={4}
              max={maxPadding}
              value={padding}
              set={(padding) => change({ padding })}
            />
          </>
        )}
        {tab === 'Charts' && (
          <>
            <OrderList
              order={layout.charts}
              names={chartNames}
              hidden={layout.hiddenCharts}
              update={(charts) => change({ charts })}
              hide={(hiddenCharts) => change({ hiddenCharts })}
            />
            <label className="layout-check"><input type="checkbox" checked={layout.graphsOpen} onChange={e=>change({graphsOpen:e.target.checked})}/>Show graphs panel</label>
            <Slider
              name="Chart height"
              value={chartHeight}
              min={108}
              max={maxChart}
              set={(chartHeight) => change({ chartHeight })}
            />
          </>
        )}
        {tab === 'Queue' && (
          <>
            <Choice
              label="Presentation"
              options={presentationChoices}
              value={layout.presentation}
              set={(presentation) => change({ presentation })}
            />
            <div className="layout-density">
              <span>Density</span>
              <DensityPicker layout={layout} change={change} />
            </div>
            <OrderList
              order={layout.columns}
              names={columnNames}
              hidden={layout.hiddenColumns}
              update={(columns) => change({ columns })}
              hide={(hiddenColumns) => change({ hiddenColumns })}
              required="name"
            />
            <Slider
              name="Table row height"
              value={layout.rowHeight}
              min={rowHeightRange[0]}
              max={rowHeightRange[1]}
              set={(rowHeight) => change({ rowHeight })}
            />
            <Slider
              name="List text size"
              value={layout.listFont}
              min={listFontRange[0]}
              max={listFontRange[1]}
              step={0.5}
              set={(listFont) => change({ listFont })}
            />
            <label className="layout-check">
              <input
                type="checkbox"
                checked={layout.thumbnails}
                onChange={(e) => change({ thumbnails: e.target.checked })}
              />
              Thumbnails instead of file icons in Table
            </label>
            {/* The desktop window is never narrower than 900 px, where this cannot apply.
                The stored choice is kept for the browser build, where it does. */}
            {!isTauri && (
              <label className="layout-check">
                <input
                  type="checkbox"
                  checked={layout.stackMetrics}
                  onChange={(e) => change({ stackMetrics: e.target.checked })}
                />
                Stack metrics on narrow windows
              </label>
            )}
          </>
        )}
        {tab === 'Inspector' && (
          <>
            <label className="layout-check">
              <input
                type="checkbox"
                checked={layout.paneOpen}
                onChange={(e) => change({ paneOpen: e.target.checked })}
              />
              Show the inspector
            </label>
            <Choice
              label="Position"
              options={dockChoices}
              value={layout.inspectorDock}
              set={(inspectorDock) => change({ inspectorDock })}
            />
            <Slider
              name="Height at the bottom"
              min={108}
              max={maxPane}
              value={paneHeight}
              set={(paneHeight) => change({ paneHeight })}
            />
          </>
        )}
        {tab === 'Status bar' && (
          <>
            {(
              [
                ['showTor', 'Tor status'],
                ['showFolder', 'Download folder'],
                ['showDisk', 'Free disk space'],
              ] as const
            ).map(([key, name]) => (
              <label key={key} className="layout-check">
                <input
                  type="checkbox"
                  checked={layout[key]}
                  onChange={(e) => change({ [key]: e.target.checked })}
                />
                {name}
              </label>
            ))}
          </>
        )}
      </div>
      <div className="layout-actions">
        <button className="btn small" onClick={reset}>
          <RotateCcw size={13} />
          Restore defaults
        </button>
        <button className="btn primary" onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/** The four themes as a radio group. Also on the Settings page. */
export function ThemePicker({ theme, setTheme }: { theme: Theme; setTheme: (theme: Theme) => void }) {
  return (
    <div className="theme-grid" role="radiogroup" aria-label="Theme">
      {themes.map((t) => (
        <button
          key={t.id}
          role="radio"
          aria-checked={theme === t.id}
          className="theme-choice"
          onClick={() => setTheme(t.id)}
        >
          <span className={'theme-swatch ' + t.id} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <strong>{t.name}</strong>
          <small>{t.note}</small>
        </button>
      ))}
    </div>
  );
}

/** Density presets as a radio group, with "Custom" when the values match none. */
export function DensityPicker({ layout, change }: { layout: Layout; change: (patch: Partial<Layout>) => void }) {
  return (
    <>
      <div className="segmented" role="radiogroup" aria-label="Queue density">
        {(Object.keys(densities) as Density[]).map((name) => (
          <button
            key={name}
            role="radio"
            aria-checked={densityOf(layout) === name}
            onClick={() => change({ ...densities[name] })}
          >
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
      </div>
      {densityOf(layout) === 'custom' && <small>Custom</small>}
    </>
  );
}
