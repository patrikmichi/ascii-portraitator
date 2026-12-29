/** What ran in the long tasks of a part of a test, from Chrome's own trace. */
import type { Browser, Page } from '@playwright/test'

interface Event {
  name: string
  ph: string
  ts: number
  dur?: number
  /** Of `dur`, the time the thread ran. The rest it waited. */
  tdur?: number
  pid: number
  tid: number
  args?: { name?: string; data?: { functionName?: string; url?: string; type?: string } }
}

const categories = ['toplevel', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'blink.user_timing', 'cc', 'gpu']

/** A long task of the page: when it began after the trace did, its whole length, and what the thread ran of it. */
export interface Task {
  at: number
  ms: number
  ran?: number
}

/**
 * Windows runners draw with software, and the page waits in Commit while the worker's preview is
 * read back, which is the runner's time and not the app's. There a task counts for what it ran.
 */
export const onWindowsRunner = process.platform === 'win32' && !!process.env.CI

/**
 * What each task the observer counted is held to: its whole length, or `byRun` what the thread
 * ran of it. One that the trace does not hold counts whole, so that none passes unseen.
 */
export function judged(counted: readonly Task[], held: readonly Task[], byRun: boolean): number[] {
  return counted.map((task) => {
    const same = held.find((each) => Math.min(each.at + each.ms, task.at + task.ms) - Math.max(each.at, task.at) > task.ms / 2)
    return (byRun ? same?.ran : undefined) ?? task.ms
  })
}

/**
 * Runs `what` while Chrome traces and, once `settled`, gives the longest task of the page: as it
 * is held to the limit, and whole.
 */
export async function measured(browser: Browser, page: Page, what: () => Promise<unknown>, { settled = async () => {}, byRun = onWindowsRunner } = {}) {
  await page.evaluate(() => {
    const kept = window as unknown as { longTasks?: PerformanceEntry[] }
    if (!kept.longTasks) {
      const tasks: PerformanceEntry[] = (kept.longTasks = [])
      new PerformanceObserver((list) => tasks.push(...list.getEntries())).observe({ type: 'longtask' })
    }
    kept.longTasks.splice(0)
  })
  const { told, held } = await trace(browser, page, what)
  await settled()
  const counted: Task[] = await page.evaluate(() => {
    const from = performance.getEntriesByName('traced').at(-1)!.startTime
    const tasks = (window as unknown as { longTasks: PerformanceEntry[] }).longTasks.splice(0)
    return tasks.map((each) => ({ at: Math.round(each.startTime - from), ms: each.duration }))
  })
  return { longest: Math.max(0, ...judged(counted, held, byRun)), whole: Math.max(0, ...counted.map((each) => each.ms)), counted, told }
}

export const traced = async (browser: Browser, page: Page, what: () => Promise<unknown>): Promise<string[]> =>
  (await trace(browser, page, what)).told

/**
 * Runs `what` while Chrome traces, and tells of every task of 50ms or more on a page's main
 * thread: when it began after `what` did, what took longest in it and on the other threads then,
 * and how much of each the thread ran. The rest it waited, for a processor or for another thread.
 */
async function trace(browser: Browser, page: Page, what: () => Promise<unknown>): Promise<{ told: string[]; held: Task[] }> {
  await browser.startTracing(page, { categories })
  await page.evaluate(() => performance.mark('traced'))
  await what()
  const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: Event[] }
  const named = (name: 'thread_name' | 'process_name') =>
    new Map(traceEvents.filter((each) => each.name === name).map((each) => [name === 'thread_name' ? `${each.pid}:${each.tid}` : `${each.pid}`, each.args!.name!]))
  const threads = named('thread_name')
  const processes = named('process_name')
  const on = (each: Event) => `${each.pid}:${each.tid}`
  const from = traceEvents.find((each) => each.name === 'traced')?.ts ?? 0
  const spans = traceEvents.filter((each) => each.ph === 'X' && each.dur !== undefined && !/RunTask|ThreadController/.test(each.name))
  const ms = (us: number) => Math.round(us / 1000)
  const tasks = traceEvents.filter((each) => each.name === 'RunTask' && each.ph === 'X' && each.dur! >= 50_000 && threads.get(on(each)) === 'CrRendererMain')
  const held = tasks.map((task) => ({
    at: ms(task.ts - from),
    ms: task.dur! / 1000,
    ...(task.tdur !== undefined && { ran: task.tdur / 1000 }),
  }))
  const told = tasks.map((task) => {
    const end = task.ts + task.dur!
    const line = ({ name, dur, tdur, ts, args }: Event) => {
      const { functionName, url, type } = args?.data ?? {}
      return `    ${ms(dur!)}ms (${tdur === undefined ? '?' : ms(tdur)} run) at +${ms(ts - task.ts)} ${[name, type, functionName, url?.split('/').pop()].filter(Boolean).join(' ')}`
    }
    const longest = (some: Event[], count: number) => some.sort((a, b) => b.dur! - a.dur!).slice(0, count)
    const inside = spans.filter((each) => on(each) === on(task) && each.ts >= task.ts && each.ts + each.dur! <= end)
    // What kept the other threads busy meanwhile, which a commit of a frame waits for.
    const beside = spans.filter((each) => on(each) !== on(task) && each.ts < end && each.ts + each.dur! > task.ts && each.dur! >= 5_000)
    return [
      `task of ${ms(task.dur!)}ms (${task.tdur === undefined ? '?' : ms(task.tdur)} run), ${ms(task.ts - from)}ms after the start`,
      ...longest(inside, 12).map(line),
      '  beside it',
      ...longest(beside, 10).map((each) => `${line(each)} (${processes.get(`${each.pid}`)}, ${threads.get(on(each))})`),
    ].join('\n')
  })
  return { told, held }
}
