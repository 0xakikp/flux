import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initApi } from './api.ts'

const root = createRoot(document.getElementById('root')!)

initApi()
  .then(() => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
  .catch((err) => {
    root.render(
      <div className="boot-error">
        <h2>Kelex engine failed to start</h2>
        <pre>{String(err)}</pre>
      </div>,
    )
  })
