// Simple configurable concurrency queue for bulk operations
// Provides add() returning a promise, onProgress callbacks, and ability to drain remaining tasks.

export interface QueueTaskResult<T = unknown> {
    status: 'fulfilled' | 'rejected'
    value?: T
    reason?: unknown
}

export interface ConcurrencyQueueOptions {
    concurrency?: number
    onProgress?: (info: { completed: number; total: number; running: number; pending: number }) => void
}

interface InternalTask {
    fn: () => Promise<unknown>
    resolve: (v: QueueTaskResult<unknown>) => void
}

export class ConcurrencyQueue {
    private options: Required<ConcurrencyQueueOptions>
    private queue: InternalTask[] = []
    private running = 0
    private completed = 0
    private total = 0
    private closed = false

    constructor(opts?: ConcurrencyQueueOptions) {
        this.options = {
            concurrency: opts?.concurrency && opts.concurrency > 0 ? opts.concurrency : 5,
            onProgress: opts?.onProgress || (() => { })
        }
    }

    add<T>(fn: () => Promise<T>): Promise<QueueTaskResult<T>> {
        if (this.closed) throw new Error('Queue closed')
        this.total++
        return new Promise<QueueTaskResult<T>>((resolve) => {
            this.queue.push({
                fn: () => fn(),
                resolve: (v: QueueTaskResult<unknown>) => resolve(v as QueueTaskResult<T>)
            })
            this.tick()
        })
    }

    close() { this.closed = true }

    private emitProgress() {
        this.options.onProgress({
            completed: this.completed,
            total: this.total,
            running: this.running,
            pending: this.queue.length
        })
    }

    private tick() {
        while (this.running < this.options.concurrency && this.queue.length > 0) {
            const task = this.queue.shift()
            if (!task) return
            this.running++
            this.emitProgress()
            task.fn()
                .then(value => task.resolve({ status: 'fulfilled', value }))
                .catch(reason => task.resolve({ status: 'rejected', reason }))
                .finally(() => {
                    this.running--
                    this.completed++
                    this.emitProgress()
                    if (this.running === 0 && this.queue.length === 0) {
                        // drain event placeholder
                    }
                    this.tick()
                })
        }
    }
}

export const runBulk = async <T, R>(
    items: T[],
    worker: (item: T, index: number) => Promise<R>,
    options?: ConcurrencyQueueOptions
): Promise<QueueTaskResult<R>[]> => {
    const q = new ConcurrencyQueue(options)
    const promises = items.map((item, idx) => q.add(() => worker(item, idx)))
    q.close()
    return Promise.all(promises)
}
