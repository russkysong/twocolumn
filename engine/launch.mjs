#!/usr/bin/env node
/**
 * Launch Two Column Local MT engine on 127.0.0.1:23173.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const server = join(__dirname, 'server.mts')
const child = spawn(process.execPath, ['--import', 'tsx', server], {
  stdio: 'inherit',
  env: process.env,
  cwd: join(__dirname, '..'),
})
// Pass shutdown on, so the server does not outlive this process.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('error', (error) => {
  console.error(`[twocolumn-local] launch_failed: ${error.message}`)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  process.exit(code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1))
})
