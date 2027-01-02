import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './editor/App'
import { Boundary, Recovery } from './editor/keep/Recovery'
import { openSession } from './editor/keep/session'
import { registerOffline } from './editor/offline/register'
import './index.css'

const root = document.getElementById('root')
if (root) {
  registerOffline()
  void openSession().then((session) => {
    createRoot(root).render(
      <StrictMode>
        {/* Work that the editor failed with twice is not brought back until that is asked for. */}
        {session.stuck ? (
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
