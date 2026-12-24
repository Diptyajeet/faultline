import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

/** Stops a program that we started, together with the programs it started itself. */
export function stopTree(child) {
  if (child.exitCode !== null || child.pid === undefined) return
  if (process.platform !== 'win32') return void child.kill()
  try {
    // On Windows, stopping a process leaves its children running.
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    // It ended by itself in this moment.
  }
}

/** Removes a temporary folder. A program that just ended may hold its files for a moment longer. */
export function removeFolder(folder) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      return rmSync(folder, { recursive: true, force: true })
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
  console.warn(`Could not remove the temporary folder ${folder}`)
}
