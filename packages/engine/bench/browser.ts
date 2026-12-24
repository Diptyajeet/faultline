import { execSync } from 'node:child_process'

execSync('pnpm exec playwright test', { stdio: 'inherit', env: { ...process.env, BENCH: '1' } })
