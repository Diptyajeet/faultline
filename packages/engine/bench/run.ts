import os from 'node:os'
import { measureEventsPerSecond } from './measure'

const runs = [1, 2, 3].map(() => measureEventsPerSecond(5))
const sorted = runs.map((run) => run.eventsPerSecond).sort((a, b) => a - b)
console.log(`Machine:   ${os.cpus()[0].model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.platform()}, Node ${process.version}`)
console.log(`Date:      ${new Date().toISOString().slice(0, 10)}`)
console.log(`Runs:      ${sorted.map((n) => n.toLocaleString('en')).join(' | ')} events a second`)
console.log(`Median:    ${sorted[1].toLocaleString('en')} events a second (target 500,000)`)
