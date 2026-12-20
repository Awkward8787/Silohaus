import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { buildLaunchArgs } from '../../shared/launch/args'
import type { Fingerprint } from '../../shared/types'

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
    server.on('error', reject)
  })
}

export function pidAlive(pid: number): boolean {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export interface LockInfo { pid: number; port: number }

export function claimLock(file: string, info: LockInfo): void {
  mkdirSync(dirname(file), { recursive: true })
  const existing = readLock(file)
  if (existing && (existing.pid === 0 || pidAlive(existing.pid))) {
    throw Object.assign(new Error('This profile is already running'), { code: 'ALREADY_RUNNING', port: existing.port })
  }
  if (existing) {
    try {
      unlinkSync(file)
    } catch {
      /* The stale lock is already gone. */
    }
  }
  const fd = openSync(file, 'wx')
  try {
    writeFileSync(fd, JSON.stringify(info))
  } finally {
    closeSync(fd)
  }
}

export function sweepStaleLocks(dir: string): string[] {
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const file = join(dir, name)
    const lock = readLock(file)
    if (!lock || !pidAlive(lock.pid)) {
      rmSync(file, { force: true })
      removed.push(file)
    }
  }
  return removed
}

export function readLock(file: string): LockInfo | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<LockInfo>
    if (typeof parsed.pid !== 'number' || !parsed.port) return null
    return { pid: parsed.pid, port: parsed.port }
  } catch {
    return null
  }
}

export function chromeVersion(binary: string): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(binary, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] })
    let output = ''
    const timer = setTimeout(() => {
      child.kill()
      resolve(null)
    }, 4000)
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.on('error', () => {
      clearTimeout(timer)
      resolve(null)
    })
    child.on('close', () => {
      clearTimeout(timer)
      resolve(output.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? null)
    })
  })
}

export interface LaunchHandle {
  pid: number
  debugPort: number
  wsEndpoint: string
  stop: (force?: boolean) => Promise<void>
  onExit: (listener: () => void) => void
}

export async function launchChromium(input: {
  binary: string
  userDataDir: string
  lockFile: string
  fingerprint: Fingerprint
  proxyPort: number | null
  proxyToken?: string | null
  extensionDir: string
  extraSwitches: string
  headless: boolean
  sandbox: boolean
  startUrl: string
}): Promise<LaunchHandle> {
  mkdirSync(input.userDataDir, { recursive: true })
  const debugPort = await freePort()
  claimLock(input.lockFile, { pid: 0, port: debugPort })
  const args = buildLaunchArgs({
    userDataDir: input.userDataDir,
    fingerprint: input.fingerprint,
    proxyPort: input.proxyPort,
    proxyToken: input.proxyToken,
    debugPort,
    extensionDir: input.extensionDir,
    extraSwitches: input.extraSwitches,
    headless: input.headless,
    sandbox: input.sandbox,
    startUrl: input.startUrl
  })
  let child: ChildProcess
  try {
    child = spawn(input.binary, args, { stdio: 'ignore' })
  } catch (error) {
    rmSync(input.lockFile, { force: true })
    throw error
  }
  if (!child.pid) {
    rmSync(input.lockFile, { force: true })
    throw new Error('Chrome did not start')
  }
  writeFileSync(input.lockFile, JSON.stringify({ pid: child.pid, port: debugPort }))
  let exitListener: (() => void) | null = null
  let exited = false
  child.on('exit', () => {
    exited = true
    rmSync(input.lockFile, { force: true })
    exitListener?.()
  })
  try {
    const wsEndpoint = await waitForDebugger(debugPort, child)
    return {
      pid: child.pid,
      debugPort,
      wsEndpoint,
      stop: (force = false) => stopChild(child, input.lockFile, force),
      onExit: (listener) => {
        if (exited) listener()
        else exitListener = listener
      }
    }
  } catch (error) {
    await stopChild(child, input.lockFile, true)
    throw error
  }
}

async function waitForDebugger(port: number, child: ChildProcess): Promise<string> {
  const started = Date.now()
  let exited = false
  child.once('exit', () => {
    exited = true
  })
  while (Date.now() - started < 15000) {
    if (exited) throw new Error('Chrome exited before the debugging port opened')
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) {
        const body = (await response.json()) as { webSocketDebuggerUrl?: string }
        if (body.webSocketDebuggerUrl) return body.webSocketDebuggerUrl
      }
    } catch {
      /* Chrome is still starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Chrome did not open a debugging port')
}

function stopChild(child: ChildProcess, lockFile: string, force: boolean): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      rmSync(lockFile, { force: true })
      resolve()
    }
    if (!child.pid || child.exitCode !== null) {
      finish()
      return
    }
    const timer = setTimeout(() => {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'])
      else try { process.kill(child.pid!, 'SIGKILL') } catch { /* already gone */ }
    }, force ? 0 : 2000)
    child.once('exit', () => {
      clearTimeout(timer)
      finish()
    })
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', ...(force ? ['/F'] : [])])
      else process.kill(child.pid, force ? 'SIGKILL' : 'SIGTERM')
    } catch {
      clearTimeout(timer)
      finish()
    }
  })
}

export function profilePaths(root: string, profileId: string) {
  return {
    userDataDir: join(root, 'profiles', profileId),
    lockFile: join(root, 'locks', `${profileId}.json`),
    extensionDir: join(root, 'staged-extensions', profileId)
  }
}
