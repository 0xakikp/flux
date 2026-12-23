import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initApi, isMacDesktop } from './api.ts'

const root = createRoot(document.getElementById('root')!)

async function start() {
  try {
    await initApi()
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  } catch (err) {
    root.render(
      <>
        {isMacDesktop && (
          <div className="topbar-inner" data-tauri-drag-region aria-hidden="true" />
        )}
        <div className="boot-error">
          <h2>Kelex engine failed to start</h2>
          <pre>{String(err)}</pre>
          <button className="btn primary" onClick={start}>Try again</button>
        </div>
      </>,
    )
  }
}

void start()
