import { ipcMain, screen } from 'electron';
import { createLogger } from '../../log/logger';
import { CHANNELS } from '../channels';
import { getSettings } from '../../store/settings';
import { streamCompletion } from '../../llm/client';
import { buildMessages } from '../../llm/prompt';
import type { ContentBlock } from '../../llm/prompt';
import { parseGhostCommands } from '../../ghost/parser';
import { startGhostSequence, isGhostCancelled } from '../../ghost/ghost';
import type { GhostCommand } from '../../types';
import { addConversation } from '../../store/history';
import { saveConversationMemory } from '../../database/memory';
import { gatherSoftwareContext, formatToolContext } from '../../tools';
import { detectSoftwareIntel, buildSoftwareContext } from '../../llm/context';
import { analyzeScene, buildSceneContext } from '../../llm/context';
import { getElementUnderCursor, describeElementForLLM, scanScreenElements, buildElementMapForLLM, enumerateAllWindows, buildWindowListForLLM } from '../../accessibility/uia';
import { synthesizeSpeech } from '../../tts/client';
import { executeToolCalls, formatToolResultsForLLM } from '../../mcp';
import { captureAroundCursor } from '../../capture/screenshot';
import { hideAllOverlays, showAllOverlays } from '../../windows/overlay';
import { MAX_TTS_TEXT_LENGTH, MAX_MULTI_STEP_ITERATIONS } from '../../constants';
import {
  broadcastLLMChunk,
  broadcastLLMDone,
  broadcastLLMError,
  broadcastTTSAudio,
  broadcastAIModeEnd,
} from '../broadcast';
import {
  currentScreenshotBase64,
  currentCursorX,
  currentCursorY,
  currentGridInfo,
  currentSessionMessages,
  cachedScreenElements,
  cachedScreenElementsTimer,
  abortController,
  setAbortController,
  setCurrentSessionMessages,
  setCachedScreenElements,
  setCachedScreenElementsTimer,
} from '../state';

const log = createLogger('handlers');

/** LLM 消息类型，与 streamCompletion 的 messages 参数一致 */
type LLMMessage = { role: string; content: string | ContentBlock[]; reasoning_content?: string | null };

/** 多步任务步骤追踪 — 记录已完成的操作，避免 LLM 重复或跳步 */
type StepRecord = {
  iteration: number;
  commands: string[];     // 执行的命令摘要（如 "realClick(640,400)"）
  llmResponse: string;    // LLM 的文字回复（去 GHOST 块后）
};

/** 当前多步任务的步骤历史 */
let multiStepHistory: StepRecord[] = [];

/** 步骤历史上限 — 避免长任务积累过多历史导致 token 超限 */
const MAX_STEP_HISTORY = 10;

/** 重置多步任务历史 */
function resetMultiStepHistory(): void {
  multiStepHistory = [];
}

/** 构建步骤历史摘要给 LLM */
function buildStepHistorySummary(): string {
  if (multiStepHistory.length === 0) return '';
  // 只保留最近的步骤，避免 token 超限
  const recentSteps = multiStepHistory.slice(-MAX_STEP_HISTORY);
  const lines: string[] = ['\n\n=== 已完成的操作步骤 ==='];
  for (const step of recentSteps) {
    lines.push(`第${step.iteration}轮: ${step.commands.join(' → ')}`);
    if (step.llmResponse) {
      lines.push(`  说明: ${step.llmResponse.substring(0, 100)}`);
    }
  }
  if (multiStepHistory.length > MAX_STEP_HISTORY) {
    lines.push(`(省略了前 ${multiStepHistory.length - MAX_STEP_HISTORY} 轮较早的步骤)`);
  }
  lines.push('=== 以上步骤已完成 ===\n');
  return lines.join('\n');
}

/** 启动 Ghost 序列并在完成后继续多步任务（首轮 + auto-retry 共用） */
function launchGhostWithContinuation(
  commands: GhostCommand[],
  originalPrompt: string,
  settings: ReturnType<typeof getSettings>,
  messages: LLMMessage[],
  iteration: number,
): void {
  // 记录本轮步骤
  multiStepHistory.push({
    iteration,
    commands: commands.map(c => `${c.action}(${c.x ?? ''},${c.y ?? ''})`),
    llmResponse: '', // 调用者应在之后更新
  });

  setTimeout(() => {
    if (isGhostCancelled()) {
      log.info('[ghost] Cancelled before sequence start, skipping');
      return;
    }
    startGhostSequence(commands, () => {
      if (isGhostCancelled()) {
        log.info('[ghost] Cancelled, skipping multi-step continuation');
        return;
      }
      continueMultiStepTask(originalPrompt, settings, messages, iteration + 1).catch(err => {
        log.error('[ghost] Multi-step continuation failed:', err);
      });
    });
  }, 2500);
}

/**
 * 多步任务视觉反馈循环
 *
 * 核心问题：LLM 基于一张截图生成所有 [GHOST] 命令。
 * 当屏幕变化后（如菜单弹出、窗口切换），后续命令基于过时的屏幕状态，会失效。
 *
 * 解决方案：每批 Ghost 命令执行完成后，重新截图并询问 LLM 是否需要继续。
 * 形成 agentic loop：执行 → 截图 → 判断 → 继续/完成。
 *
 * 改进：
 * - 步骤历史追踪：记录每轮执行了什么，避免 LLM 重复或跳步
 * - 增强续步提示：告知 LLM 已完成步骤、当前进度、剩余任务
 * - 执行验证：检查 Ghost 命令是否成功执行
 */
async function continueMultiStepTask(
  originalPrompt: string,
  settings: ReturnType<typeof getSettings>,
  previousMessages: LLMMessage[],
  iteration: number,
): Promise<void> {
  // Check cancellation at every entry point
  if (isGhostCancelled()) {
    log.info('[ghost] Cancelled, stopping multi-step task');
    resetMultiStepHistory();
    return;
  }

  if (iteration >= MAX_MULTI_STEP_ITERATIONS) {
    log.info('[ghost] Max iterations reached, stopping multi-step task');
    broadcastLLMChunk('\n\n[多步任务已达最大步数，如需继续请再次提问]');
    resetMultiStepHistory();
    return;
  }

  log.info('[ghost] Multi-step continuation, iteration', iteration, 'history steps:', multiStepHistory.length);

  // 1. 隐藏 overlay 并重新截图
  hideAllOverlays();
  await new Promise(r => setTimeout(r, 300)); // 稍微多等一点让 UI 稳定

  // Check cancellation after async wait
  if (isGhostCancelled()) {
    log.info('[ghost] Cancelled during screenshot wait, stopping');
    showAllOverlays();
    resetMultiStepHistory();
    return;
  }

  try {
    const screenshot = await captureAroundCursor({ x: currentCursorX, y: currentCursorY });
    showAllOverlays();

    // Check cancellation after screenshot
    if (isGhostCancelled()) {
      log.info('[ghost] Cancelled after screenshot, stopping');
      resetMultiStepHistory();
      return;
    }

    if (!screenshot || !screenshot.base64) {
      log.warn('[ghost] Screenshot failed, cannot continue multi-step task');
      resetMultiStepHistory();
      return;
    }

    // 2. 构建步骤历史摘要
    const stepHistory = buildStepHistorySummary();

    // 3. 构建续步提示 — 告知 LLM 当前状态和进度
    const continuationPrompt = `[系统：上一步操作已完成。这是操作后的新屏幕截图。

原始任务：${originalPrompt}

当前进度：第 ${iteration} 轮操作已完成（共允许 ${MAX_MULTI_STEP_ITERATIONS} 轮）。
${stepHistory}
请根据当前屏幕状态判断：
1) 如果任务已完成，回复"任务完成"并简要说明结果。
2) 如果需要继续操作，提供下一步的 [GHOST] 命令块。
3) 如果发现上一步操作没有达到预期效果（如点击没反应、窗口没弹出），请调整策略重试。

重要：
- 不要重复已经完成的步骤
- 每次只提供接下来 2-4 步操作
- 操作之间加 wait 命令让 UI 有时间响应
- 如果连续 2 次操作无效果，请告知用户可能需要手动操作]`;

    // 4. 构建消息：携带新截图 + 步骤历史
    const nextMessages: LLMMessage[] = [
      previousMessages[0], // system prompt
      ...previousMessages.slice(1), // 历史对话
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: continuationPrompt,
          },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${screenshot.base64}` },
          },
        ],
      },
    ];

    // 5. 流式调用 LLM
    let continuationResponse = '';
    const continuationAbort = new AbortController();
    setAbortController(continuationAbort);

    await streamCompletion(settings, nextMessages, continuationAbort.signal, {
      onChunk: (text: string) => {
        // Check cancellation during streaming
        if (isGhostCancelled()) {
          continuationAbort.abort();
          return;
        }
        continuationResponse += text;
        broadcastLLMChunk(text);
      },
      onDone: () => {
        // Check cancellation before executing next batch
        if (isGhostCancelled()) {
          log.info('[ghost] Cancelled after LLM done, stopping');
          resetMultiStepHistory();
          return;
        }

        log.info('[ghost] Continuation LLM done, response length:', continuationResponse.length);

        // 6. 解析命令和清理文本
        const nextCommands = parseGhostCommands(continuationResponse, currentGridInfo ?? undefined);
        const cleanText = continuationResponse.replace(/\[GHOST\][\s\S]*?\[\/GHOST\]/gi, '').trim();

        // 检查 LLM 是否认为任务已完成
        // 使用更严格的匹配：要求"任务完成"作为独立短语出现，而非嵌入在其他句子中
        const taskDonePattern = /(?:^|\n)\s*(?:任务完成|task\s*complete)\s*[。.!！\n]?/i;
        const isTaskDone = taskDonePattern.test(cleanText) || (nextCommands.length === 0 && cleanText.length > 20);

        // 记录本轮步骤
        multiStepHistory.push({
          iteration,
          commands: nextCommands.map(c => `${c.action}(${c.x ?? ''},${c.y ?? ''})`),
          llmResponse: cleanText.substring(0, 200),
        });

        if (nextCommands.length > 0 && !isTaskDone) {
          log.info('[ghost] Continuation produced', nextCommands.length, 'commands');
          // 7. 执行新命令，完成后递归继续
          setTimeout(() => {
            if (isGhostCancelled()) {
              log.info('[ghost] Cancelled before next sequence, stopping');
              resetMultiStepHistory();
              return;
            }
            startGhostSequence(nextCommands, () => {
              if (isGhostCancelled()) {
                log.info('[ghost] Cancelled after sequence, stopping continuation');
                resetMultiStepHistory();
                return;
              }
              continueMultiStepTask(originalPrompt, settings, nextMessages, iteration + 1).catch(err => {
                log.error('[ghost] Multi-step continuation failed:', err);
                resetMultiStepHistory();
              });
            });
          }, 500);
        } else {
          log.info('[ghost] Task complete or no more commands, multi-step task done');
          if (isTaskDone) {
            log.info('[ghost] LLM indicated task is complete or no more commands needed');
          }
          // 任务完成，广播 AI_MODE_END 让 overlay 切回 AmbientDashboard
          broadcastAIModeEnd();
          resetMultiStepHistory();
        }
      },
      onError: (msg: string) => {
        log.error('[ghost] Continuation LLM error:', msg);
        resetMultiStepHistory();
        broadcastLLMError(msg);
        broadcastAIModeEnd();
      },
    });
  } catch (err) {
    log.error('[ghost] Multi-step screenshot/LLM failed:', err);
    showAllOverlays();
    resetMultiStepHistory();
  } finally {
    setAbortController(null);
  }
}

export function registerLLMHandlers(): void {
  ipcMain.handle(CHANNELS.LLM_QUERY, async (_e, prompt: string) => {
    const queryStartTime = Date.now();
    log.info('LLM query received, prompt:', prompt.substring(0, 100));
    const settings = getSettings();

    // 新查询开始时重置多步任务历史
    resetMultiStepHistory();
    log.info('API settings:', { apiBase: settings.apiBase, modelName: settings.modelName, hasKey: !!settings.apiKey });
    if (!settings.apiKey) {
      log.warn('No API key configured');
      broadcastLLMError('API key not configured. Set it in system tray → Settings.');
      return;
    }

    // Wait for screenshot to be ready (captured in background after trigger)
    // With fast-response mode, the screenshot may not be ready yet when the
    // user submits their query. Wait up to 10 seconds for it.
    if (!currentScreenshotBase64) {
      log.info('Screenshot not ready yet, waiting...');
      const screenshotReady = await new Promise<boolean>((resolve) => {
        const deadline = Date.now() + 10_000;
        const check = setInterval(() => {
          if (currentScreenshotBase64) {
            clearInterval(check);
            resolve(true);
          } else if (Date.now() > deadline) {
            clearInterval(check);
            resolve(false);
          }
        }, 200);
      });
      if (!screenshotReady) {
        log.warn('Screenshot still not ready after 10s, proceeding without image');
        // Continue without screenshot — LLM will work with text context only
      }
    }

    setAbortController(new AbortController());
    let fullResponse = '';

    try {
      // BUG-03 fix: 不再使用 history.ts 的 getRecentConversations 注入上下文
      // 历史上下文现在统一由 memory.ts 的 buildMemoryContext 处理（语义检索 + 时间衰减）
      // addConversation 仍保留用于内存中的当前会话上下文
      const history: Array<{ prompt: string; response: string }> = [];

      // === PARALLEL: Run all PowerShell-dependent queries concurrently ===
      // 之前串行执行 ~8-10s，现在并行 ~2s（最慢的那个决定总时间）
      // UIA 全屏扫描(~3-5s) 改为后台预取，不阻塞 LLM 查询
      const [softwareIntel, uiaElement, allWindowsResult] = await Promise.all([
        // 1. Detect active software (~2s PowerShell)
        detectSoftwareIntel().catch((err: unknown) => {
          log.warn('Software detection failed:', err);
          return null;
        }),
        // 2. UIA element under cursor (~2s PowerShell)
        getElementUnderCursor(currentCursorX, currentCursorY).catch((err: unknown) => {
          log.debug('UIA query failed:', err);
          return null;
        }),
        // 3. 枚举所有窗口（~200ms，用 Win32 EnumWindows，非常快）
        enumerateAllWindows().catch((err: unknown) => {
          log.debug('Window enumeration failed (non-critical):', err);
          return [];
        }),
      ]);

      // UIA 全屏扫描在后台预取，不阻塞 LLM 查询
      // 使用缓存的扫描结果（如果有），否则启动后台扫描
      let screenElementsResult: typeof cachedScreenElements = cachedScreenElements || [];
      if (!cachedScreenElements) {
        log.info('No cached screen elements, starting background scan');
        scanScreenElements(undefined, 50).then(elements => {
          setCachedScreenElements(elements);
          log.info('Background screen scan complete:', elements.length, 'elements');
          // 5分钟后过期
          setCachedScreenElementsTimer(setTimeout(() => { setCachedScreenElements(null); setCachedScreenElementsTimer(null); }, 5 * 60 * 1000));
        }).catch(err => {
          log.debug('Background screen scan failed (non-critical):', err);
        });
      } else {
        log.info('Using cached screen elements:', cachedScreenElements.length);
      }

      const detectedSoftware = softwareIntel?.description || softwareIntel?.name;
      if (detectedSoftware) {
        log.info('Detected software:', detectedSoftware);
      }

      // 第二轮并行：依赖第一轮结果的查询
      const [toolContextResult] = await Promise.all([
        // 1. Gather tool context (depends on softwareIntel)
        (async () => {
          try {
            if (softwareIntel?.description) {
              const toolContext = await gatherSoftwareContext(softwareIntel.description);
              if (toolContext) {
                const formatted = formatToolContext(toolContext);
                log.info('Tool context gathered, length:', formatted.length);
                return formatted;
              }
            }
          } catch (err) {
            log.warn('Tool context gathering failed (non-critical):', err);
          }
          return '';
        })(),
      ]);

      // Build software intelligence context string
      const softwareIntelContext = softwareIntel ? buildSoftwareContext(softwareIntel) : '';
      if (softwareIntel) {
        log.info('Software intelligence:', softwareIntel.name, softwareIntel.commonActions?.length, 'actions');
      }
      const toolContextStr = toolContextResult || '';

      // UIA context (already queried in parallel above)
      let uiaContext = '';
      if (uiaElement) {
        uiaContext = '\n\n' + describeElementForLLM(uiaElement);
        log.info('UIA element:', uiaElement.controlType, '"'+uiaElement.name+'"', 'clickable:', uiaElement.isClickable);
      } else {
        log.info('UIA: no element found under cursor');
      }

      // UIA 全屏扫描结果（已在上面并行获取）
      let elementMapContext = '';
      try {
        if (screenElementsResult && screenElementsResult.length > 0) {
          const gridInfoForMap = currentGridInfo ? {
            cols: currentGridInfo.cols,
            rows: currentGridInfo.rows,
            cellW: currentGridInfo.cellW,
            cellH: currentGridInfo.cellH,
            imageScale: currentGridInfo.imageScale,
            displayX: currentGridInfo.displayX,
            displayY: currentGridInfo.displayY,
          } : undefined;
          // 传入当前活动进程名，让元素地图标注哪个应用是活跃的
          const activeProc = softwareIntel?.name || '';
          elementMapContext = buildElementMapForLLM(screenElementsResult, gridInfoForMap, activeProc);
          log.info('UIA scanned', screenElementsResult.length, 'elements, clickable:', screenElementsResult.filter(e => e.isClickable).length);
        }
      } catch (err) {
        log.debug('UIA element map build failed (non-critical):', err);
      }

      // Scene analysis: combine software detection + UIA + window title
      // to determine what scene the user is in (image editing, 3D, office, etc.)
      let sceneContext = '';
      try {
        const sceneResult = analyzeScene(
          softwareIntel?.name || '',
          softwareIntel?.description || '',
          uiaElement,
        );
        sceneContext = buildSceneContext(sceneResult);
        log.info('Scene analysis:', sceneResult.category, 'confidence:', sceneResult.confidence, 'tool:', sceneResult.toolState || 'none');
      } catch (err) {
        log.debug('Scene analysis failed (non-critical):', err);
      }

      // BUG-05 fix: pass actual screen resolution
      const cursorDisplay = screen.getDisplayNearestPoint({ x: currentCursorX, y: currentCursorY });
      const logicalScreenWidth = cursorDisplay.size.width;
      const logicalScreenHeight = cursorDisplay.size.height;

      // 传给 LLM 的尺寸应该是图片实际尺寸（缩放后），不是逻辑屏幕尺寸
      // LLM 看到的是缩放后的图片，按图片像素估算坐标更准确
      // imageScale = 缩放后图片宽度 / 逻辑屏幕宽度
      const imageScale = currentGridInfo?.imageScale ?? 1;
      const imageScreenWidth = Math.round(logicalScreenWidth * imageScale);
      const imageScreenHeight = Math.round(logicalScreenHeight * imageScale);

      log.info('Building messages for LLM with cursor at:', currentCursorX, currentCursorY, 'image size:', imageScreenWidth, 'x', imageScreenHeight, '(logical:', logicalScreenWidth, 'x', logicalScreenHeight, ')');
      const gridInfoForPrompt = currentGridInfo ? {
        cols: currentGridInfo.cols,
        rows: currentGridInfo.rows,
        cellW: currentGridInfo.cellW,
        cellH: currentGridInfo.cellH,
      } : undefined;
      // 窗口列表上下文（枚举所有打开的窗口，包括被遮挡的）
      let windowListContext = '';
      try {
        if (allWindowsResult && allWindowsResult.length > 0) {
          windowListContext = buildWindowListForLLM(allWindowsResult, logicalScreenWidth, logicalScreenHeight);
          log.info('Enumerated', allWindowsResult.length, 'windows');
        }
      } catch (err) {
        log.debug('Window list build failed (non-critical):', err);
      }

      // Combine all context: tool context + software intel + scene analysis + UIA element info + element map + window list
      const fullContext = toolContextStr + softwareIntelContext + sceneContext + uiaContext + elementMapContext + windowListContext;
      const messages = buildMessages(prompt, currentScreenshotBase64, currentCursorX, currentCursorY, history, detectedSoftware, gridInfoForPrompt, fullContext, imageScreenWidth, imageScreenHeight);

      // 注入当前会话的多轮对话历史
      // buildMessages 返回 [system, user_with_image]，我们需要在 system 后面插入历史消息
      const finalMessages = [messages[0]]; // system message
      for (const msg of currentSessionMessages) {
        finalMessages.push(msg);
      }
      // 最后一条是当前用户消息（带截图）
      finalMessages.push(messages[1]);

      log.info('Starting LLM stream completion, session history:', currentSessionMessages.length, 'messages');
      await streamCompletion(settings, finalMessages, abortController!.signal, {
        onChunk: (text: string) => {
          fullResponse += text;
          broadcastLLMChunk(text);
        },
        onDone: async () => {
          try {
          log.info('LLM stream complete, full response length:', fullResponse.length, 'elapsed:', Date.now() - queryStartTime, 'ms');
          broadcastLLMDone();

          // === MCP Tool 调用 ===
          // 如果 LLM 响应中包含 [TOOL] 调用，执行它们并可能触发第二轮 LLM
          const { toolResults, cleanedText } = await executeToolCalls(fullResponse);
          let finalResponse = cleanedText || fullResponse;

          if (toolResults.length > 0) {
            log.info('Executed', toolResults.length, 'tool calls');
            // 将 tool 结果格式化并追加到响应中
            const toolResultText = formatToolResultsForLLM(toolResults);
            finalResponse = finalResponse + toolResultText;

            // 如果有 tool 结果，广播给用户看
            for (const { name, result } of toolResults) {
              if (result.display) {
                broadcastLLMChunk(`\n${result.display}\n`);
              }
            }
          }

          // Strip ghost commands before saving
          const cleanResponse = finalResponse.replace(/\[GHOST\][\s\S]*?\[\/GHOST\]/gi, '').trim();

          // MiMo API 兼容：assistant 消息必须包含 reasoning_content 字段
          // 否则多轮对话时 MiMo 会报 400 错误
          const assistantMessage: LLMMessage = {
            role: 'assistant',
            content: cleanResponse,
            reasoning_content: null,
          };

          // 保存到当前会话历史（用于多轮对话上下文）
          currentSessionMessages.push({ role: 'user', content: prompt } as { role: string; content: string });
          currentSessionMessages.push(assistantMessage as { role: string; content: string });

          // P-06 fix: 限制会话历史最大长度，避免内存泄漏和 token 超限
          const MAX_SESSION_MESSAGES = 20; // 10 轮对话
          if (currentSessionMessages.length > MAX_SESSION_MESSAGES) {
            setCurrentSessionMessages(currentSessionMessages.slice(-MAX_SESSION_MESSAGES));
          }

          // Save conversation to history (内存，用于当前会话上下文)
          addConversation({
            prompt,
            response: cleanResponse,
            cursorX: currentCursorX,
            cursorY: currentCursorY,
          });
          log.info('Conversation saved to history');

          // BUG-05 fix: 延迟保存到 AI 记忆数据库，避免阻塞主进程
          setImmediate(() => {
            saveConversationMemory({
              prompt,
              response: cleanResponse,
              software: detectedSoftware || '',
            });
          });

          // Parse and trigger ghost commands after response completes.
          // Delay 2.5s so user can read the text response BEFORE clicks start.
          const ghostCommands = parseGhostCommands(fullResponse, currentGridInfo ?? undefined);
          if (ghostCommands.length > 0) {
            log.info('Parsed', ghostCommands.length, 'ghost commands:', ghostCommands.map(c => `${c.action}(${c.grid || `${c.x},${c.y}`})`).join(' -> '));

            // 更新步骤记录的 llmResponse
            const lastStep = multiStepHistory[multiStepHistory.length - 1];
            if (lastStep) lastStep.llmResponse = cleanResponse.substring(0, 200);

            launchGhostWithContinuation(ghostCommands, prompt, settings, finalMessages, 0);
          } else {
            log.info('No ghost commands found in response. Full response (first 500):', fullResponse.substring(0, 500));

            // Auto-retry: if the user asked for an action but LLM didn't generate [GHOST] commands,
            // retry once with an explicit reminder to include [GHOST] commands.
            const actionKeywords = /打开|点击|按下|选择|导航|找到|运行|启动|关闭|引导|操作|帮我|教我|怎么|如何|open|click|press|select|navigate|find|run|launch|close|guide|help|how/i;
            if (actionKeywords.test(prompt) && !fullResponse.includes('[GHOST]')) {
              log.info('[ghost] User requested an action but no [GHOST] commands — auto-retrying with reminder');
              const retryMessages = [...finalMessages];
              retryMessages.push({
                role: 'user',
                content: '[系统提醒：你刚才的回复缺少 [GHOST] 命令块。用户要求了操作，你必须包含 [GHOST]...[/GHOST] 块来执行动作。请只输出 [GHOST] 命令块，不需要重复文字说明。]',
              });
              let retryResponse = '';
              // Retry silently — only extract GHOST commands, don't broadcast text to UI
              // (the user already saw the original text response)
              // 使用同一个 AbortController，这样用户取消时重试也会中止
              const retryAbortSignal = abortController?.signal ?? new AbortController().signal;
              streamCompletion(settings, retryMessages, retryAbortSignal, {
                onChunk: (text: string) => { retryResponse += text; },
                onDone: () => {
                  log.info('[ghost] Retry LLM stream complete, response length:', retryResponse.length);
                  const retryCommands = parseGhostCommands(retryResponse, currentGridInfo ?? undefined);
                  if (retryCommands.length > 0) {
                    log.info('[ghost] Retry produced', retryCommands.length, 'ghost commands');
                    launchGhostWithContinuation(retryCommands, prompt, settings, retryMessages, 0);
                  } else {
                    log.info('[ghost] Retry still produced no ghost commands');
                  }
                },
                onError: (msg: string) => {
                  log.warn('[ghost] Retry LLM error:', msg);
                },
              }).catch(err => {
                log.error('[ghost] Retry LLM request failed:', err);
              });
              // Don't return — continue to TTS for the original response
            }
          }

          // Auto-trigger TTS for the response (first 2000 chars)
          if (cleanResponse.length > 0) {
            const ttsSettings = getSettings();
            if (ttsSettings.ttsEnabled && ttsSettings.apiKey && ttsSettings.apiBase) {
              const ttsText = cleanResponse.substring(0, MAX_TTS_TEXT_LENGTH);
              log.info('Auto-triggering TTS for response, text length:', ttsText.length);
              synthesizeSpeech(ttsSettings, { text: ttsText })
                .then((result) => {
                  try {
                    broadcastTTSAudio(result.audioBase64);
                  } catch (broadcastErr) {
                    log.error('Auto-TTS broadcast failed:', broadcastErr);
                  }
                })
                .catch((err) => {
                  log.error('Auto-TTS failed:', err);
                });
            } else {
              log.debug('Auto-TTS skipped: tts disabled or apiBase/apiKey not configured');
            }
          }
          } catch (onDoneErr) {
            log.error('[LLM] onDone handler error:', onDoneErr);
            broadcastLLMError(`Response processing failed: ${onDoneErr instanceof Error ? onDoneErr.message : String(onDoneErr)}`);
          }
        },
        onError: (msg: string) => {
          log.warn('LLM error:', msg);
          broadcastLLMError(msg);
        },
      });
    } catch (err) {
      log.error('LLM request failed:', err);
      if ((err as Error).name !== 'AbortError') {
        broadcastLLMError(`LLM request failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      setAbortController(null);
    }
  });
}
