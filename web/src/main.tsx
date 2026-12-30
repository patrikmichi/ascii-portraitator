import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './editor/App'
import { trying } from './editor/keep/attempts'
import { openSession } from './editor/keep/session'
import './index.css'

const root = document.getElementById('root')
if (root) {
  void openSession().then((session) => {
    if (session.read.kind === 'work') trying()
    createRoot(root).render(
      <StrictMode>
        <App session={session} />
      </StrictMode>,
    )
  })
}
