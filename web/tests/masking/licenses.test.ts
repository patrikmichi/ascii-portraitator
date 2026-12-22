import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8')

it('the license texts of the served runtime are served with it, for the installed version', async () => {
  const { version } = JSON.parse(await read('node_modules/onnxruntime-web/package.json')) as { version: string }
  const list = await read('public/models/LICENSES.md')
  expect(list).toContain(`ONNX Runtime Web ${version}`)
  for (const [file, text] of [
    ['onnxruntime-LICENSE.txt', 'Permission is hereby granted'],
    ['onnxruntime-ThirdPartyNotices.txt', 'THIRD PARTY SOFTWARE NOTICES'],
  ]) {
    expect(list).toContain(`](${file})`)
    expect(await read(`public/models/${file}`)).toContain(text)
  }
})
