import type { Job, JobReply } from './jobs'
import type { CutMask } from './types'

/** Runs a job in a worker of its own, which ending it cancels. */
export function runJob(job: Job, signal: AbortSignal): Promise<CutMask> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./jobs.ts', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    const settle = (finish: () => void) => {
      signal.removeEventListener('abort', abort)
      worker.terminate()
      finish()
    }
    const abort = () => settle(() => reject(signal.reason))
    signal.addEventListener('abort', abort)
    worker.onerror = (event) => settle(() => reject(new Error(event.message || 'The mask worker stopped.')))
    worker.onmessage = ({ data }: MessageEvent<JobReply>) =>
      settle(() => ('error' in data ? reject(new Error(data.error)) : resolve(data.mask)))
    worker.postMessage(job)
  })
}
