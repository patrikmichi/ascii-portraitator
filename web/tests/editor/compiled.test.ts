/**
 * The React Compiler leaves a component it cannot follow as it is written, without a word, and the
 * editor then draws again what has not changed. The editor and the canvas must be compiled.
 */
import { transformAsync } from '@babel/core'
import reactCompiler, { type LoggerEvent } from 'babel-plugin-react-compiler'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const editor = fileURLToPath(new URL('../../src/editor/', import.meta.url))

async function compiled(file: string) {
  const events: LoggerEvent[] = []
  await transformAsync(readFileSync(editor + file, 'utf8'), {
    filename: editor + file,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ['jsx', 'typescript'] },
    plugins: [[reactCompiler, { logger: { logEvent: (_: unknown, event: LoggerEvent) => events.push(event) } }]],
  })
  return events
}

const canvas = readdirSync(`${editor}canvas`).filter((name) => name.endsWith('.tsx')).map((name) => `canvas/${name}`)

test.each([
  ['App.tsx', ['App']],
  ['canvas/CanvasScreen.tsx', ['Screen']],
  ['document/usePictures.ts', ['usePictures']],
  ...canvas.filter((file) => file !== 'canvas/CanvasScreen.tsx').map((file): [string, string[]] => [file, []]),
])('%s is compiled', async (file, names) => {
  const events = await compiled(file)
  expect(events.flatMap((event) => (event.kind === 'CompileError' ? [`${event.fnLoc?.start.line}: ${event.detail.reason}`] : []))).toEqual([])
  const done = events.flatMap((event) => (event.kind === 'CompileSuccess' ? [event.fnName] : []))
  expect(done).toEqual(expect.arrayContaining(names))
}, 60_000)
