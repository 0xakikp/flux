// Settings: the engine, privacy, the browser extension and appearance, as a workspace of its own.
// Every control changes something real. Sections sit in a column on the chrome surface, like the
// sidebar, with a search that finds any setting by name, explanation or purpose. Each section
// opens with a line on what it covers, then its rows under small group labels. Long explanations
// fold under "More". A setting an environment variable fixes says so at the row, in the section's
// opening and beside the section's name. A change is sent the moment it is made and confirmed at
// its row. The rows, their controls and the saving are settingRows.tsx's (settingRows,
// useEngineSettings), so nothing here holds a setting of its own.
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownUp, Check, Gauge, Info, Lock, Palette, Puzzle, Search, Shield, X, type LucideIcon } from 'lucide-react';
import { ConnectedBrowsers } from './Pairing';
import { settingRows, useEngineSettings, type EngineSettings, type SettingRow, type SettingsProps } from './settingRows';
import {
  engineSections,
  groupRows,
  highlight,
  searchSettings,
  sectionSummaries,
  settingsSections,
  splitNote,
  type SettingsSection,
} from './settingsModel';
import { TabList } from './Tabs';
import { tabPanel } from './tabModel';

const icons: Record<SettingsSection, LucideIcon> = {
  Transfers: ArrowDownUp,
  Speed: Gauge,
  Privacy: Shield,
  Browser: Puzzle,
  Appearance: Palette,
};

const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many);

function Row({ row, engine, query }: { row: SettingRow; engine: EngineSettings; query: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [summary, more] = splitNote(row.note ?? '');
  const described = [row.fixedBy && id + '-fixed', summary && id + '-note', more && id + '-more'].filter(Boolean).join(' ');
  const here = engine.about === row.id;
  const [before, match, after] = highlight(row.label, query);
  return (
    <div className={'settings-row' + (row.wide ? ' wide' : '') + (row.fixedBy ? ' fixed' : '')} data-setting={row.id}>
      <div className="settings-text">
        <span className="settings-label" id={id + '-label'}>
          {before}
          {match && <mark>{match}</mark>}
          {after}
        </span>
        {row.fixedBy && (
          <span className="settings-fixed" id={id + '-fixed'}>
            <Lock size={11} strokeWidth={2} aria-hidden="true" />
            Set by <code>{row.fixedBy}</code>
            <span className="settings-fixed-why">. Remove that variable and start FLUX again to change it here.</span>
          </span>
        )}
        {summary && (
          <p id={id + '-note'}>
            {summary}
            {more && (
              <>
                {' '}
                <button
                  type="button"
                  className="settings-more"
                  aria-expanded={open}
                  aria-controls={id + '-more'}
                  onClick={() => setOpen(!open)}
                >
                  {open ? 'Less' : 'More'}
                </button>
              </>
            )}
          </p>
        )}
        {more && (
          <p id={id + '-more'} className="settings-more-text" hidden={!open}>
            {more}
          </p>
        )}
      </div>
      <div className="settings-control">
        {row.control({ 'aria-labelledby': id + '-label', 'aria-describedby': described || undefined })}
        {here && engine.status && !engine.error && (
          // The page's live region announces it; this is the visible confirmation at the row.
          <span className="settings-saved" aria-hidden="true">
            <Check size={13} strokeWidth={2.2} />
            {row.id === 'extractor' ? engine.status.replace(/^Video extractor is /, '').replace(/\.$/, '') : 'Saved'}
          </span>
        )}
      </div>
      {here && engine.error && (
        <p className="form-error settings-error" role="alert">
          {engine.error}
        </p>
      )}
    </div>
  );
}

function Groups({ rows, engine, query = '' }: { rows: SettingRow[]; engine: EngineSettings; query?: string }) {
  const base = useId();
  return groupRows(rows).map((group, i) => (
    <section className="settings-group" key={group.name} aria-labelledby={base + i}>
      {/* A group of one row named like the group (Theme) needs no label over the row's own. */}
      <h3 className={'settings-group-label' + (group.rows.length === 1 && group.rows[0].label === group.name ? ' sr' : '')} id={base + i}>
        {group.name}
      </h3>
      {group.rows.map((row) => (
        <Row row={row} engine={engine} query={query} key={row.id} />
      ))}
    </section>
  ));
}

export function SettingsPage(props: SettingsProps) {
  const { section, setSection, config, open } = props;
  const engine = useEngineSettings(config, props.setConfig);
  const rows = settingRows(props, engine);
  const tabs = useId();
  const [query, setQuery] = useState('');
  const results = useRef<HTMLDivElement>(null);
  const found = searchSettings(rows, query);
  const searching = query.trim() !== '';
  const fixedIn = (name: SettingsSection) => rows.filter((row) => row.section === name && row.fixedBy).length;
  const shown = rows.filter((row) => row.section === section);
  const fixedHere = fixedIn(section);
  const empty = <p className="settings-empty">Engine settings appear when FLUX is connected to its engine.</p>;

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    } else if (e.key === 'Enter' || (e.key === 'ArrowDown' && searching)) {
      // Enter goes to the first result's control, so a search ends where the change is made.
      const first = results.current?.querySelector<HTMLElement>(
        '.settings-control :is(input, select, button, [role=radio][aria-checked=true]):not(:disabled)',
      );
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <main className="settings-page" aria-labelledby={tabs + '-title'}>
      <nav className="settings-nav" aria-labelledby={tabs + '-title'}>
        <h1 className="settings-title" id={tabs + '-title'}>
          Settings
        </h1>
        <div className="settings-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a setting"
            placeholder="Find a setting"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              engine.clear();
            }}
            onKeyDown={onSearchKey}
          />
          {query && (
            <button type="button" className="settings-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
        <TabList
          id={tabs}
          vertical
          className={'settings-tabs' + (searching ? ' searching' : '')}
          label="Settings sections"
          tabs={settingsSections}
          selected={section}
          select={(next) => {
            setQuery('');
            setSection(next);
            engine.clear();
          }}
          content={(name) => {
            const Icon = icons[name];
            const hits = found.filter((row) => row.section === name).length;
            const fixed = fixedIn(name);
            return (
              <>
                <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
                <span className="settings-tab-name">{name}</span>
                {searching ? (
                  <span className={'settings-tab-count' + (hits ? '' : ' none')}>
                    {hits || ''}
                    <span className="sr">{' ' + plural(hits, 'match', 'matches')}</span>
                  </span>
                ) : (
                  fixed > 0 && (
                    <span className="settings-tab-fixed" title={plural(fixed, 'setting', 'settings') + ' set by environment variables'}>
                      <Lock size={12} strokeWidth={2} aria-hidden="true" />
                      <span className="sr">{', ' + plural(fixed, 'setting', 'settings') + ' set by environment variables'}</span>
                    </span>
                  )
                )}
              </>
            );
          }}
        />
        <div className="settings-nav-foot">
          <button type="button" className="settings-about" onClick={() => open('about')}>
            <Info size={15} strokeWidth={1.7} aria-hidden="true" />
            About FLUX
          </button>
        </div>
      </nav>
      <div className="settings-canvas">
        {searching ? (
          <div className="settings-content" ref={results} role="region" aria-label={'Settings matching ' + query.trim()}>
            <header className="settings-head">
              <h2>{found.length ? plural(found.length, 'setting', 'settings') + ' found' : 'Nothing found'}</h2>
              <p>
                {found.length
                  ? 'Change them here, or choose a section to see the settings around them.'
                  : 'No setting matches “' + query.trim() + '”. Try a word such as limit, Tor, retry or theme.'}
              </p>
            </header>
            {settingsSections.map((name) => {
              const hits = found.filter((row) => row.section === name);
              if (!hits.length) return null;
              return (
                <div className="settings-found" key={name}>
                  <button
                    type="button"
                    className="settings-found-section"
                    onClick={() => {
                      setQuery('');
                      setSection(name);
                    }}
                  >
                    {name}
                  </button>
                  <Groups rows={hits} engine={engine} query={query} />
                </div>
              );
            })}
          </div>
        ) : (
          <section {...tabPanel(tabs, section)} className="settings-content">
            <header className="settings-head">
              <h2>{section}</h2>
              <p>{sectionSummaries[section]}</p>
              {fixedHere > 0 && (
                <p className="settings-head-fixed">
                  <Lock size={12} strokeWidth={2} aria-hidden="true" />
                  {fixedHere === 1
                    ? 'One setting here is set by an environment variable, so it cannot be changed while FLUX runs with it.'
                    : fixedHere + ' settings here are set by environment variables, so they cannot be changed while FLUX runs with them.'}
                </p>
              )}
            </header>
            {!config && engineSections.includes(section) ? empty : <Groups rows={shown} engine={engine} />}
            {section === 'Browser' && (config ? <ConnectedBrowsers /> : empty)}
          </section>
        )}
        {/* Announces each answer from the engine; D shows it at the row as well. */}
        <p className="sr" role="status">
          {engine.status}
        </p>
        {engine.error && !rows.some((row) => row.id === engine.about && (!searching ? row.section === section : found.includes(row))) && (
          <p className="form-error settings-error-page" role="alert">
            {engine.error}
          </p>
        )}
      </div>
    </main>
  );
}
