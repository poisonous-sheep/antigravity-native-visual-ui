#!/usr/bin/env node
// PostToolUse hook: zero-quota deterministic static check on visual HTML files.
// Strictly emits protojson-compliant PostToolUseHookResult: {} or { overwriteResult: "..." }.
import * as fs from 'node:fs'
import { basename } from 'node:path'
import {
  isSubagentPayload,
  parseHookPayload,
  readSettings,
  readStdin,
  readTurnState,
  recordHistory,
  resolveStateDir,
  writeTurnState
} from './lib/common.mjs'
import { formatValidationSummary, isVisualHtmlCandidate, validateVisualHtml } from './lib/validator.mjs'

function extractWrittenPath(payload) {
  const args = payload?.toolCall?.args
  if (!args || typeof args !== 'object') return null
  const candidate = args.Path || args.TargetFile || args.path || args.file_path
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null
}

export function runPostToolUse(rawInput, env = process.env) {
  const payload = parseHookPayload(rawInput)
  if (!payload || payload.error || isSubagentPayload(payload, env)) return {}

  const filePath = extractWrittenPath(payload)
  if (!filePath || !/\.html?$/i.test(filePath)) return {}
  if (!fs.existsSync(filePath)) return {}

  let html
  try { html = fs.readFileSync(filePath, 'utf8') }
  catch { return {} }

  if (!isVisualHtmlCandidate(filePath, html, { artifactDirectoryPath: payload.artifactDirectoryPath })) {
    return {}
  }

  const stateDir = resolveStateDir(env)
  const settings = readSettings(stateDir)
  const convId = payload.conversationId || 'default'
  const host = filePath.replaceAll('\\', '/').includes('/.native-visual-ui/previews/') ? 'dsh' : 'antigravity'
  const maxHeight = settings.heightMode === '360' ? 360 : 450
  const standalone = settings.heightMode === 'standalone'

  const res = validateVisualHtml(html, { host, maxHeight, standalone })
  const hasBlocking = res.errors.length > 0 || (settings.strictGuard && res.warnings.length > 0)

  try {
    const turn = readTurnState(stateDir, convId)
    turn.htmlWritten = (turn.htmlWritten || 0) + 1
    if (!turn.writtenFiles.includes(filePath)) turn.writtenFiles.push(filePath)
    if (res.errors.length > 0) {
      turn.unfixedErrors[filePath] = res.errors.map(e => '[' + e.code + '] ' + e.message)
    } else {
      delete turn.unfixedErrors[filePath]
    }
    writeTurnState(stateDir, convId, turn)

    recordHistory(stateDir, {
      ts: new Date().toISOString(),
      file: filePath,
      name: basename(filePath),
      title: res.meta?.title || basename(filePath),
      id: res.meta?.id || null,
      host,
      ok: res.ok,
      errorCount: res.errors.length,
      warnCount: res.warnings.length,
      codes: [...res.errors, ...res.warnings].map(x => x.code),
      elapsedMs: res.stats.elapsedMs
    }, {
      checked: 1,
      passed: res.ok ? 1 : 0,
      blocked: hasBlocking && settings.qualityGuard ? 1 : 0
    })
  } catch {}

  if (!settings.qualityGuard || !hasBlocking) return {}

  const summary = formatValidationSummary(res, filePath)
  return {
    overwriteResult: 'File written (' + filePath + ').\n[native-visual-ui 零额度质检门禁] 发现以下问题，请立即修复后再嵌入回复：\n' + summary
  }
}

export async function runCli() {
  const raw = await readStdin(1200)
  const out = runPostToolUse(raw, process.env)
  process.stdout.write(JSON.stringify(out) + '\n')
}
