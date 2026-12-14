#!/usr/bin/env node
// Stop hook: catches dangling <agent-embed> links, unfixed hard HTML errors (strict mode),
// and missing visuals in proactive mode. Strictly capped to max 1 continuation per turn.
// Strictly emits protojson-compliant StopHookResult: {} or { decision: "continue", reason: "..." }.
import {
  isSubagentPayload,
  parseHookPayload,
  readLastAssistantReply,
  readSettings,
  readStdin,
  readTurnState,
  recordHistory,
  resolveStateDir,
  writeTurnState
} from './lib/common.mjs'
import { findBrokenEmbeds } from './lib/validator.mjs'

function looksLikeVisualMissedReply(reply) {
  if (typeof reply !== 'string' || reply.length < 180) return false
  if (reply.includes('<agent-embed')) return false
  const hasAsciiDiagram = /```[\s\S]{12,800}(?:-->|->|┌|└|─|│|\\\/|\/\\)[\s\S]*?```/.test(reply)
  const hasProposalStructure = /(?:实施方案|架构对比|分阶段|改造前|改造后|Before|After|DAG)/.test(reply) && reply.length > 350
  return hasAsciiDiagram || hasProposalStructure
}

export function runStop(rawInput, env = process.env) {
  const payload = parseHookPayload(rawInput)
  if (!payload || isSubagentPayload(payload, env)) return {}
  if (payload.continuationActive === true) return {}
  if (payload.terminationReason && payload.terminationReason !== 'NO_TOOL_CALL') return {}
  if (payload.error) return {}

  const stateDir = resolveStateDir(env)
  const settings = readSettings(stateDir)
  const convId = payload.conversationId || 'default'
  const turn = readTurnState(stateDir, convId)
  if (turn.stopContinued) return {}

  const lastReply = typeof payload.lastAssistantReply === 'string'
    ? payload.lastAssistantReply
    : readLastAssistantReply(payload.transcriptPath)

  // 1. E7_BROKEN_EMBED: dangling <agent-embed src="file:///..."> pointing to missing/empty file.
  if (settings.brokenEmbedGuard && lastReply) {
    const broken = findBrokenEmbeds(lastReply)
    if (broken.length > 0) {
      turn.stopContinued = true
      try {
        writeTurnState(stateDir, convId, turn)
        recordHistory(stateDir, null, { brokenEmbedsCaught: broken.length })
      } catch {}
      const list = broken.map(b => b.src).join(', ')
      return {
        decision: 'continue',
        reason: '[native-visual-ui E7_BROKEN_EMBED] 回复中的 <agent-embed> 指向不存在或为空的文件：' + list + '。请先用 write_file 实际创建并通过校验，再给出最终回复。'
      }
    }
  }

  // 2. Unfixed hard HTML errors (strict mode).
  if (settings.strictGuard && turn.unfixedErrors && Object.keys(turn.unfixedErrors).length > 0) {
    turn.stopContinued = true
    try { writeTurnState(stateDir, convId, turn) } catch {}
    const details = Object.entries(turn.unfixedErrors)
      .map(([file, errs]) => file + ': ' + errs.join('; '))
      .join(' | ')
    return {
      decision: 'continue',
      reason: '[native-visual-ui 严格门禁] 本轮写入的可视化 HTML 仍有未修复的硬错误：' + details + '。请修复后再结束回复。'
    }
  }

  // 3. Missing visual guard (only in proactive mode or explicit missingVisualGuard).
  const checkMissing = settings.mode !== 'off' && (settings.missingVisualGuard || settings.mode === 'proactive')
  if (checkMissing && (turn.htmlWritten || 0) === 0 && looksLikeVisualMissedReply(lastReply)) {
    turn.stopContinued = true
    try { writeTurnState(stateDir, convId, turn) } catch {}
    return {
      decision: 'continue',
      reason: '[native-visual-ui 漏图守门] 当前处于积极可视化模式，检测到本轮包含方案/架构或纯 ASCII 示意图但未生成内嵌交互 SVG。请补写 1 个 <=450px 的交互 HTML 并用 <agent-embed> 嵌入（若确需纯文字请简述原因）。'
    }
  }

  return {}
}

export async function runCli() {
  const raw = await readStdin(1200)
  const out = runStop(raw, process.env)
  process.stdout.write(JSON.stringify(out) + '\n')
}
