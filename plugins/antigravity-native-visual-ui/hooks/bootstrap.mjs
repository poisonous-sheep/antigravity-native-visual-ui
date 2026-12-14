#!/usr/bin/env node
// Standalone fail-open hook bootstrapper for Native Visual UI.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const VALID_EVENTS = new Set(['PreInvocation', 'PostToolUse', 'Stop'])
const SAFE_SCRIPT_RE = /^[A-Za-z0-9_.-]+\.mjs$/

async function run() {
  const [eventName, scriptName] = process.argv.slice(2)
  if (!VALID_EVENTS.has(eventName) || !SAFE_SCRIPT_RE.test(scriptName || '')) {
    process.stdout.write('{}\n')
    return
  }
  const here = dirname(fileURLToPath(import.meta.url))
  const target = resolve(join(here, scriptName))
  const mod = await import(pathToFileURL(target).href)
  if (typeof mod.runCli === 'function') {
    await mod.runCli()
  } else {
    process.stdout.write('{}\n')
  }
}

run().catch(() => {
  process.stdout.write('{}\n')
})
