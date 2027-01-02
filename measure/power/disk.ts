// A disk that stops at the moment that it is told, in a container of Linux (#798). Everything that had not reached it
// is lost, as when the computer has no power, and what is outside of it goes on.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const MAPPED = '/dev/mapper/wl-power'
const run = (name: string, ...args: string[]) =>
  execFileSync(name, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()

export interface Disk {
  /** Where it is mounted. */
  path: string
  /** Everything that was written until now reaches it. */
  settle(): void
  /** Stops it, ends every other process, and mounts it again with what it has. */
  cut(): Promise<void>
  /** Gives back what the system of the container shares with the others. */
  close(): Promise<void>
}

/** Ends whatever could still write. Nothing else works in this container. */
function endAll() {
  for (const name of readdirSync('/proc'))
    if (/^\d+$/.test(name) && name !== '1' && Number(name) !== process.pid)
      try {
        process.kill(Number(name), 'SIGKILL')
      } catch {
        // It ended meanwhile.
      }
}

export function newDisk(path: string, backing: string): Disk {
  mkdirSync(path, { recursive: true })
  rmSync(backing, { force: true })
  // The system of every container is the same one, so the disk of a trial that was ended by force is still there.
  const left = run('losetup', '--all')
    .split('\n')
    .filter((line) => line.includes(basename(backing)))
    .map((line) => line.slice(0, line.indexOf(':')))
  for (const loop of left) {
    spawnSync('python3', ['measure/power/disk.py', 'remove', loop], { stdio: 'ignore' })
    run('losetup', '--detach', loop)
  }
  run('truncate', '-s', '1G', backing)
  const loop = run('losetup', '--find', '--show', backing)
  const device = (action: string) => run('python3', 'measure/power/disk.py', action, loop)
  const mount = () => run('mount', '-t', 'ext4', MAPPED, path)
  /** Takes the disk away from every program, whatever they were doing. */
  const leave = async () => {
    for (let tries = 0; spawnSync('umount', [path]).status !== 0; tries += 1) {
      if (tries > 200) throw new Error(`Something still uses ${path}.`)
      endAll()
      await sleep(25)
    }
  }
  device('make')
  run('mkfs.ext4', '-q', MAPPED)
  mount()
  return {
    path,
    settle: () => void run('sync', '-f', join(path, '.')),
    async cut() {
      // The disk goes first, so what a program writes as it ends is lost too.
      device('cut')
      endAll()
      await leave()
      device('back')
      mount()
    },
    async close() {
      await leave()
      device('remove')
      run('losetup', '--detach', loop)
    },
  }
}
