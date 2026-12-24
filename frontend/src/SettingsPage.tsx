// Settings: the engine, privacy, the browser extension and appearance on one page. Every control
// changes something real. Engine settings are sent the moment they change and show what the
// engine answered; a setting an environment variable fixes is shown with the variable's name.
// The rows and their saving are in settingRows.tsx, shared with Direction D's layout
// (explore/SettingsD.tsx, review builds only).
import { useId } from 'react';
import { Info } from 'lucide-react';
import { useShownDirection } from './explore/direction';
import { SettingsD } from './explore/SettingsD';
import { ConnectedBrowsers } from './Pairing';
import { settingRows, useEngineSettings, type EngineSettings, type SettingRow, type SettingsProps } from './settingRows';
import { engineSections, settingsSections } from './settingsModel';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';
import './Settings.css';

/** One setting: its name and explanation on the left, its control on the right. */
function Setting({ row }: { row: SettingRow }) {
  const id = useId();
  const { note, fixedBy } = row;
  const described = note || fixedBy ? id + '-note' : undefined;
  return (
    <div className="setting">
      <div className="setting-text">
        <span className="setting-label" id={id + '-label'}>
          {row.label}
        </span>
        {(note || fixedBy) && (
          <p id={described}>
            {fixedBy ? 'Set by ' + fixedBy + '. Remove that variable to change it here. ' : ''}
            {note}
          </p>
        )}
      </div>
      <div className="setting-control">{row.control({ 'aria-labelledby': id + '-label', 'aria-describedby': described })}</div>
    </div>
  );
}

type Props = SettingsProps;

export function SettingsPage(props: Props) {
  const direction = useShownDirection();
  const engine = useEngineSettings(props.config, props.setConfig);
  const rows = settingRows(props, engine);
  // Direction D (design review) lays out the same rows and state its own way.
  if (direction === 'd') return <SettingsD {...props} rows={rows} engine={engine} />;
  return <CurrentSettings {...props} rows={rows} engine={engine} />;
}

function CurrentSettings({ section, setSection, config, open, rows, engine }: Props & { rows: SettingRow[]; engine: EngineSettings }) {
  const tabs = useId();
  const empty = <p className="settings-empty">Engine settings appear when FLUX is connected to its engine.</p>;
  const shown = rows.filter((row) => row.section === section);
  return (
    <main className="settings-page" aria-labelledby={tabs + '-title'}>
      <div className="content settings-content">
        <div className="heading">
          <h1 id={tabs + '-title'}>Settings</h1>
          <button className="btn small" onClick={() => open('about')}>
            <Info size={14} /> About FLUX
          </button>
        </div>
        <TabList
          id={tabs}
          className="settings-tabs"
          label="Settings sections"
          tabs={settingsSections}
          selected={section}
          select={(next) => {
            setSection(next);
            engine.clear();
          }}
        />
        <section {...tabPanel(tabs, section)} className="settings-section">
          {!config && engineSections.includes(section)
            ? empty
            : shown.map((row) =>
                row.wide ? (
                  <div className="setting setting-wide" key={row.id}>
                    <div className="setting-text">
                      <span className="setting-label">{row.label}</span>
                    </div>
                    {row.control({ 'aria-labelledby': '' })}
                  </div>
                ) : (
                  <Setting row={row} key={row.id} />
                ),
              )}
          {section === 'Browser' && (config ? <ConnectedBrowsers /> : empty)}
          <p className="settings-status" role="status">
            {engine.status}
          </p>
          {engine.error && (
            <p className="form-error" role="alert">
              {engine.error}
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
