#!/usr/bin/env node
// PreInvocation hook: zero steady-state overhead when settings are at defaults.
// Strictly emits protojson-compliant PreInvocationHookResult: {} or { injectSteps: [...] }.
import {
  DEFAULT_SETTINGS,
  isSubagentPayload,
  parseHookPayload,
  readSettings,
  readStdin,
  resolveStateDir,
  writeTurnState
} from './lib/common.mjs'

export function runPreInvocation(rawInput, env = process.env) {
  const payload = parseHookPayload(rawInput)
  if (!payload || isSubagentPayload(payload, env)) return {}

  const invocationNum = Number(payload.invocationNum ?? 0)
  if (invocationNum !== 0) return {}

  const stateDir = resolveStateDir(env)
  const convId = payload.conversationId || 'default'
  try {
    writeTurnState(stateDir, convId, {
      htmlWritten: 0,
      writtenFiles: [],
      unfixedErrors: {},
      stopContinued: false
    })
  } catch {}

  const settings = readSettings(stateDir)
  const notes = []
  if (settings.mode === 'off') {
    notes.push('Native Visual UI panel mode is OFF: skip generating inline HTML/SVG visuals this turn unless the user explicitly asks for one.')
  } else if (settings.mode === 'proactive') {
    notes.push('Native Visual UI panel mode is PROACTIVE: for plans, mechanisms, math/geometry, or comparisons, write a verified interactive HTML/SVG visual and embed it with <agent-embed>.')
  }
  if (settings.heightMode === '360') {
    notes.push('Native Visual UI height preference: keep inline embeds compact (<= 360px).')
  } else if (settings.heightMode === 'standalone') {
    notes.push('Native Visual UI placement preference: deliver rich visuals as standalone artifact links rather than inline embeds.')
  }
  if (settings.reducedMotion === 'reduce') {
    notes.push('Native Visual UI motion preference: default animations to paused/static.')
  }

  if (notes.length === 0 || (
    settings.mode === DEFAULT_SETTINGS.mode &&
    settings.heightMode === DEFAULT_SETTINGS.heightMode &&
    settings.reducedMotion === DEFAULT_SETTINGS.reducedMotion
  )) {
    return {}
  }

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '[native-visual-ui] ' + notes.join(' ')
        }
      }
    ]
  }
}

export async function runCli() {
  const raw = await readStdin(1200)
  const out = runPreInvocation(raw, process.env)
  process.stdout.write(JSON.stringify(out) + '\n')
}
