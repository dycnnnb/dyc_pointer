/**
 * AI 图片分析模块 — 使用 LLM 视觉模型分析照片
 *
 * 核心功能：
 * 1. 场景描述：生成照片内容的自然语言描述
 * 2. 物体检测：识别照片中的主要物体/元素
 * 3. 情感分析：判断照片的整体氛围
 * 4. 智能分类：自动归类（风景/人像/美食/建筑/动物/其他）
 * 5. 批量分析：支持全量批量处理，自动跳过已分析照片
 */

import * as fs from 'fs';
import * as path from 'path';
import { createLogger } from '../log/logger';
import { getSettings } from '../store/settings';
import { broadcast } from '../ipc/broadcast';
import { CHANNELS } from '../ipc/channels';

import { updatePhotoAnalysis, getPhotoStats, getPhotos, getDb as getPhotoDb } from '../database/photo-album';

const log = createLogger('photo-analysis');

// ─── 图片转 base64 ────────────────────────────────────────

function imageToBase64(filePath: string): { base64: string; mimeType: string } | null {
  try {
    if (!fs.existsSync(filePath)) return null;

    const buffer = fs.readFileSync(filePath);
    // 限制图片大小（>10MB 的图片压缩或跳过）
    if (buffer.length > 10 * 1024 * 1024) {
      log.warn('Image too large for analysis, skipping:', filePath, 'size:', Math.round(buffer.length / 1024 / 1024), 'MB');
      return null;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.png': 'image/png', '.gif': 'image/gif',
      '.webp': 'image/webp', '.bmp': 'image/bmp',
    };
    const mimeType = mimeMap[ext] || 'image/jpeg';

    return {
      base64: buffer.toString('base64'),
      mimeType,
    };
  } catch (err) {
    log.error('Failed to read image:', filePath, err);
    return null;
  }
}

// ─── 单张图片 AI 分析 ─────────────────────────────────────

export type PhotoAnalysisResult = {
  description: string;
  tags: string[];
  mood: string;
  category: string;
};

type ChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
};

export async function analyzePhoto(photoId: number, filePath: string): Promise<PhotoAnalysisResult | null> {
  const settings = getSettings();
  if (!settings.apiKey) {
    log.error('API key not configured');
    return null;
  }

  const imageData = imageToBase64(filePath);
  if (!imageData) return null;

  const prompt = `请分析这张照片，以 JSON 格式返回以下信息：
{
  "description": "照片内容的详细描述（2-3句话）",
  "tags": ["标签1", "标签2", "标签3"],
  "mood": "照片的整体氛围（如：温暖、宁静、活力、忧郁、欢快等）",
  "category": "照片分类（风景/人像/美食/建筑/动物/室内/运动/其他）"
}

只返回 JSON，不要其他内容。`;

  try {
    const url = `${settings.apiBase.replace(/\/+$/, '')}/v1/chat/completions`;

    const body = JSON.stringify({
      model: settings.modelName,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${imageData.mimeType};base64,${imageData.base64}`,
                detail: 'low', // 使用低分辨率模式节省 token
              },
            },
          ],
        },
      ],
      max_tokens: 500,
      temperature: 0.3,
    });

    log.info('Analyzing photo:', filePath);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      log.error('Photo analysis API error:', response.status, text.slice(0, 200));
      return null;
    }

    const data = await response.json() as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content as string;
    if (!content) {
      log.error('Empty response from photo analysis API');
      return null;
    }

    // 解析 JSON（兼容 markdown code fence 包裹）
    let jsonStr = content.trim();
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) jsonStr = jsonMatch[1].trim();

    const result = JSON.parse(jsonStr) as PhotoAnalysisResult;

    // 写入数据库
    updatePhotoAnalysis(photoId, {
      description: result.description || '',
      tags: result.tags || [],
      mood: result.mood || '',
      category: result.category || '',
    });

    log.info('Photo analysis complete:', filePath, 'category:', result.category, 'tags:', result.tags?.join(','));
    return result;
  } catch (err) {
    log.error('Photo analysis failed:', filePath, err);
    return null;
  }
}

// ─── 批量分析 ─────────────────────────────────────────────

export type BatchAnalysisProgress = {
  total: number;
  completed: number;
  current: string;
  errors: string[];
};

/** 批量全量分析的批大小 — 每批从数据库取多少条未分析照片 */
const BATCH_SIZE = 100;

/**
 * 全量批量分析照片
 *
 * 关键设计：
 * 1. 使用数据库查询直接获取未分析照片（aiDescription 为空），不再依赖 getPhotos 的 limit 参数
 * 2. 分批获取，每批 BATCH_SIZE 条，避免一次性加载太多数据
 * 3. 自动跳过已分析的照片（aiDescription != ''）
 * 4. 通过 IPC 广播实时进度
 */
export async function batchAnalyzePhotos(
  onProgress?: (progress: BatchAnalysisProgress) => void,
): Promise<{ analyzed: number; errors: string[] }> {
  log.info('Starting batch analysis...');

  // 先获取统计信息
  const stats = getPhotoStats();
  const unanalyzed = stats.totalPhotos - stats.analyzedPhotos;
  log.info('Batch analysis:', stats.totalPhotos, 'total,', stats.analyzedPhotos, 'already analyzed,', unanalyzed, 'to analyze');

  if (unanalyzed <= 0) {
    log.info('No unanalyzed photos, skipping batch analysis');
    broadcastProgress({ total: 0, completed: 0, current: '所有照片已分析完毕', errors: [] });
    return { analyzed: 0, errors: [] };
  }

  const progress: BatchAnalysisProgress = {
    total: unanalyzed,
    completed: 0,
    current: '',
    errors: [],
  };

  let analyzed = 0;
  let offset = 0;

  // 分批获取未分析照片，直到没有更多
  while (true) {
    const database = getPhotoDb();
    if (!database) break;

    // 直接从数据库查询未分析的照片，不经过 getPhotos 的 limit 限制
    const photos = database.prepare(
      "SELECT * FROM photos WHERE aiDescription = '' ORDER BY importedAt ASC LIMIT ? OFFSET ?"
    ).all(BATCH_SIZE, offset) as Array<{ id: number; filePath: string; fileName: string }>;

    if (photos.length === 0) break;

    log.info('Batch analysis: processing', photos.length, 'photos (offset:', offset, ')');

    for (const photo of photos) {
      progress.current = photo.fileName;
      broadcastProgress(progress);
      onProgress?.(progress);

      const result = await analyzePhoto(photo.id, photo.filePath);
      if (result) {
        analyzed++;
      } else {
        progress.errors.push(photo.fileName);
      }

      progress.completed++;
      broadcastProgress(progress);
      onProgress?.(progress);

      // 限流：每张照片间隔 1 秒，避免 API 限频
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    offset += BATCH_SIZE;

    // 如果本批不足 BATCH_SIZE，说明已经是最后一批
    if (photos.length < BATCH_SIZE) break;
  }

  log.info('Batch analysis complete:', analyzed, 'photos analyzed,', progress.errors.length, 'errors');
  return { analyzed, errors: progress.errors };
}

/** 通过 IPC 广播分析进度 */
function broadcastProgress(progress: BatchAnalysisProgress): void {
  try {
    broadcast(CHANNELS.ALBUM_TAG_PROGRESS, progress);
  } catch { /* ignore broadcast errors */ }
}
