/** Stands in for a worker: the test decides when and how each request is answered. */
export class FakeWorker<Request = unknown> {
  static all: FakeWorker[] = []
  requests: Request[] = []
  terminated = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(request: Request) {
    this.requests.push(request)
  }
  terminate() {
    this.terminated = true
  }
  answer(value: number, logits = false) {
    this.onmessage!({ data: { mask: { width: 1, height: 1, data: new Uint8Array([value]) }, logits } })
  }
  fail(error: string) {
    this.onmessage!({ data: { error } })
  }
}
