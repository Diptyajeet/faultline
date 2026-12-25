// Connects a deployment: creates the tables in the database, makes the two secret keys, and stores them on
// Vercel and Cloudflare. Secrets are never shown and never written to a file. docs/DEPLOYMENT.md explains when to run it.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'

const PNPM_REALTIME = 'pnpm --filter @faultline/realtime exec'

/** Runs a command. A secret goes in as its input, because arguments are visible to other programs. */
function run(step, command, { input, env } = {}) {
  process.stdout.write(`${step}... `)
  const result = spawnSync(command, { shell: true, input: input ?? '', encoding: 'utf8', env: { ...process.env, ...env } })
  if (result.status === 0) return console.log('done')
  const secrets = [input, env?.DATABASE_URL].filter(Boolean)
  const output = secrets.reduce((text, secret) => text.replaceAll(secret, '(hidden)'), `${result.stdout}${result.stderr}`)
  console.log(`failed\n\n${output.trim()}`)
  process.exit(1)
}

/** Asks without showing what is typed or pasted. */
function askHidden(question) {
  process.stdout.write(question)
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() })
  const lines = createInterface({ input: process.stdin, output: silent, terminal: Boolean(process.stdin.isTTY) })
  return new Promise((resolve) => lines.once('line', (line) => {
    lines.close()
    console.log()
    resolve(line.trim())
  }))
}

// A database that was created through Vercel already has its address in the project.
const known = process.env.DATABASE_URL
const database = known ?? await askHidden('Paste the pooled connection string from Neon and press Enter (it stays hidden): ')
if (!/^postgres(ql)?:\/\/\S+$/.test(database)) {
  console.log('That is not a connection string. It starts with postgresql://')
  process.exit(1)
}

const roomSecret = randomBytes(32).toString('hex')
const store = (name, value) => run(`Storing ${name} on Vercel`, `vercel env add ${name} production --force --sensitive`, { input: value })

run('Creating the tables', 'pnpm db:migrate', { env: { DATABASE_URL: database } })
run('Storing ROOM_SECRET on Cloudflare', `${PNPM_REALTIME} wrangler secret put ROOM_SECRET`, { input: roomSecret })
store('ROOM_SECRET', roomSecret)
store('BETTER_AUTH_SECRET', randomBytes(32).toString('hex'))
if (!known) store('DATABASE_URL', database)
console.log('\nEverything is connected. Deploy the web app again, so that it uses the new settings.')
