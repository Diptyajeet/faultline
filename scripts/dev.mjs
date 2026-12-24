/**
 * Starts the whole app on this computer: the web app and the realtime server,
 * with a database in the folder .data. No accounts, no Docker, no internet.
 *
 *   node scripts/dev.mjs                 development, with hot reloading
 *   node scripts/dev.mjs --production    the result of "pnpm build"
 *   --port=3000 --realtime-port=8787     preferred ports; the next free ones are used
 *   --memory                             start with an empty database and keep nothing
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { removeFolder, stopTree } from './stop.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const has = (name) => process.argv.includes(`--${name}`)
const option = (name, fallback) => Number(process.argv.find((each) => each.startsWith(`--${name}=`))?.split('=')[1] ?? fallback)

const isFree = (port, host) => new Promise((resolve) => {
  const probe = createServer()
  probe.once('error', () => resolve(false))
  probe.listen({ port, host }, () => probe.close(() => resolve(true)))
})
async function freePort(port) {
  while (!(await isFree(port, '::')) || !(await isFree(port, '127.0.0.1'))) port++
  return port
}

/** Secrets for this computer only. They are made once, so that you stay signed in. */
function localSecrets() {
  const file = join(root, '.data', 'local-secrets.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  mkdirSync(dirname(file), { recursive: true })
  const secrets = { auth: randomBytes(32).toString('hex'), room: randomBytes(32).toString('hex') }
  writeFileSync(file, JSON.stringify(secrets))
  return secrets
}

const [port, realtimePort] = [await freePort(option('port', 3000)), await freePort(option('realtime-port', 8787))]
const secrets = localSecrets()
const env = {
  BETTER_AUTH_SECRET: secrets.auth,
  BETTER_AUTH_URL: `http://localhost:${port}`,
  PGLITE_DIR: has('memory') ? 'memory://' : join(root, '.data', 'pglite'),
  REALTIME_URL: `http://localhost:${realtimePort}`,
  ROOM_SECRET: secrets.room,
  NEXT_TELEMETRY_DISABLED: '1',
  WRANGLER_SEND_METRICS: 'false',
  WRANGLER_HIDE_BANNER: 'true',
  ...process.env,
}

/** With --memory the rooms still need a folder. It is new each time and removed at the end. */
const roomsFolder = join(root, '.data', has('memory') ? `rooms-${process.pid}` : 'rooms')
if (has('memory')) process.on('exit', () => removeFolder(roomsFolder))

const children = []
function run(folder, script, args) {
  const cwd = join(root, 'apps', folder)
  const child = spawn(process.execPath, [join(cwd, 'node_modules', ...script), ...args], { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] })
  child.on('exit', (code) => stop(code ?? 1))
  children.push(child)
}
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  children.forEach(stopTree)
  process.exitCode = code
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

console.log(`\n  Faultline: http://localhost:${port}\n`)
run('realtime', ['wrangler', 'bin', 'wrangler.js'], ['dev', `--port=${realtimePort}`, '--ip=127.0.0.1', '--var', `ROOM_SECRET:${env.ROOM_SECRET}`, '--show-interactive-dev-session=false', '--log-level=warn',
  '--persist-to', roomsFolder])
run('web', ['next', 'dist', 'bin', 'next'], [has('production') ? 'start' : 'dev', '-p', String(port)])
