import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './editor/App'
import { failures, trying } from './editor/keep/attempts'
import { Boundary, Recovery } from './editor/keep/Recovery'
import { openSession } from './editor/keep/session'
import { registerOffline } from './editor/offline/register'
import './index.css'

const root = document.getElementById('root')
if (root) {
  registerOffline()
  void openSession().then((session) => {
    const restores = session.read.kind === 'work'
    // Work that the editor failed with twice is not brought back until that is asked for.
    const stuck = restores && failures() >= 2
    if (restores && !stuck) trying()
    createRoot(root).render(
      <StrictMode>
        {stuck ? (
          <Recovery session={session} repeated />
        ) : (
          <Boundary session={session}>
            <App session={session} />
          </Boundary>
        )}
      </StrictMode>,
    )
  })
}
