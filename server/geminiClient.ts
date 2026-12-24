import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { AiRequestStatus, BilingualApiError } from '../src/shared/types';

export const RETRYABLE_HTTP_STATUSES = new Set([503, 429, 500, 504]);
export const DEFAULT_BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000] as const;
export const DEFAULT_MAX_ATTEMPTS = 4;
export const DEFAULT_FALLBACK_MAX_ATTEMPTS = 2;

export const PRIMARY_ANALYZE_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_ANALYZE_MODELS = ['gemini-3.1-flash-lite'] as const;

export const PRIMARY_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const FALLBACK_TRANSCRIBE_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

export interface ExtractedGeminiError {
  statusCode: number;
  apiStatus?: string;
  rawMessage: string;
  retryable: boolean;
  missingApiKey: boolean;
}

export class GeminiApiError extends Error {
  public readonly httpStatus: number;
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly messageAr: string;
  public readonly messageEn: string;
  public readonly attempts: number;
  public readonly modelsTried: string[];

  constructor(details: BilingualApiError & { cause?: unknown }) {
    super(details.messageEn);
    this.name = 'GeminiApiError';
    this.httpStatus = details.httpStatus;
    this.code = details.code;
    this.retryable = details.retryable;
    this.messageAr = details.messageAr;
    this.messageEn = details.messageEn;
    this.attempts = details.attempts;
    this.modelsTried = details.modelsTried;
  }

  toPayload(): BilingualApiError & { error: string; errorAr: string; errorEn: string } {
    return {
      httpStatus: this.httpStatus,
      code: this.code,
      retryable: this.retryable,
      messageAr: this.messageAr,
      messageEn: this.messageEn,
      attempts: this.attempts,
      modelsTried: this.modelsTried,
      error: this.messageEn,
      errorAr: this.messageAr,
      errorEn: this.messageEn,
    };
  }
}

export function isRetryableGeminiStatus(statusCode?: number): boolean {
  return typeof statusCode === 'number' && RETRYABLE_HTTP_STATUSES.has(statusCode);
}

/**
 * Extracts structured HTTP status and gRPC/REST status strings from `@google/genai` SDK errors,
 * including errors whose `.message` contains raw JSON payloads like `{"error":{"code":503,"status":"UNAVAILABLE"}}`.
 */
export function extractGeminiErrorDetails(err: unknown): ExtractedGeminiError {
  const anyErr = err as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: { code?: unknown; status?: unknown };
    response?: { status?: unknown };
    error?: { code?: unknown; status?: unknown; message?: unknown };
  } | null;

  const rawMessage =
    typeof anyErr?.message === 'string'
      ? anyErr.message
      : typeof err === 'string'
      ? err
      : 'Unknown Gemini AI error';

  let statusCode = 0;
  let apiStatus: string | undefined;

  // 1. Direct numeric fields on error or response
  const numericCandidates = [
    anyErr?.status,
    anyErr?.statusCode,
    anyErr?.code,
    anyErr?.response?.status,
    anyErr?.error?.code,
  ];
  for (const val of numericCandidates) {
    if (typeof val === 'number' && val >= 100 && val < 600) {
      statusCode = val;
      break;
    }
    if (typeof val === 'string' && /^\d{3}$/.test(val.trim())) {
      statusCode = Number(val.trim());
      break;
    }
  }

  if (typeof anyErr?.error?.status === 'string') {
    apiStatus = anyErr.error.status;
  } else if (typeof anyErr?.status === 'string' && !/^\d+$/.test(anyErr.status)) {
    apiStatus = anyErr.status;
  }

  // 2. Inspect embedded JSON object inside rawMessage
  const jsonStart = rawMessage.indexOf('{');
  const jsonEnd = rawMessage.lastIndexOf('}');
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart, jsonEnd + 1)) as {
        error?: { code?: number; status?: string; message?: string };
        code?: number;
        status?: string;
      };
      const inner = parsed.error || parsed;
      if (!statusCode && typeof inner.code === 'number') {
        statusCode = inner.code;
      }
      if (!apiStatus && typeof inner.status === 'string') {
        apiStatus = inner.status;
      }
    } catch {
      // Ignore invalid JSON fragments
    }
  }

  // 3. Fallback regex inspection of message text
  if (!statusCode) {
    const codeMatch = rawMessage.match(/\b(503|429|500|504|400|401|403|404)\b/);
    if (codeMatch) {
      statusCode = Number(codeMatch[1]);
    }
  }

  if (!apiStatus) {
    const statusMatch = rawMessage.match(
      /\b(UNAVAILABLE|RESOURCE_EXHAUSTED|INTERNAL|DEADLINE_EXCEEDED|INVALID_ARGUMENT|PERMISSION_DENIED|UNAUTHENTICATED|NOT_FOUND)\b/
    );
    if (statusMatch) {
      apiStatus = statusMatch[1];
    }
  }

  if (!statusCode && apiStatus) {
    if (apiStatus === 'UNAVAILABLE') statusCode = 503;
    else if (apiStatus === 'RESOURCE_EXHAUSTED') statusCode = 429;
    else if (apiStatus === 'INTERNAL') statusCode = 500;
    else if (apiStatus === 'DEADLINE_EXCEEDED') statusCode = 504;
    else if (apiStatus === 'INVALID_ARGUMENT') statusCode = 400;
    else if (apiStatus === 'UNAUTHENTICATED') statusCode = 401;
    else if (apiStatus === 'PERMISSION_DENIED') statusCode = 403;
    else if (apiStatus === 'NOT_FOUND') statusCode = 404;
  }

  // 4. Transient network errors map to retryable 503/504
  const netCode = String(anyErr?.code || anyErr?.cause?.code || '');
  if (
    !statusCode &&
    (/ECONNRESET|EAI_AGAIN|ENOTFOUND|ECONNREFUSED|fetch failed/i.test(rawMessage) ||
      /ECONNRESET|EAI_AGAIN|ECONNREFUSED/.test(netCode))
  ) {
    statusCode = 503;
    apiStatus = apiStatus || 'UNAVAILABLE';
  }
  if (!statusCode && (/ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|timed out/i.test(rawMessage) || netCode === 'ETIMEDOUT')) {
    statusCode = 504;
    apiStatus = apiStatus || 'DEADLINE_EXCEEDED';
  }

  const missingApiKey =
    /GEMINI_API_KEY/i.test(rawMessage) && /(missing|not configured|invalid)/i.test(rawMessage);
  if (missingApiKey && !statusCode) {
    statusCode = 401;
    apiStatus = 'UNAUTHENTICATED';
  }

  if (!statusCode) {
    statusCode = 502;
  }

  return {
    statusCode,
    apiStatus,
    rawMessage,
    retryable: isRetryableGeminiStatus(statusCode),
    missingApiKey,
  };
}

export function formatFriendlyGeminiError(
  err: unknown,
  context?: { attempts?: number; modelsTried?: string[] }
): BilingualApiError {
  if (err instanceof GeminiApiError) {
    return {
      httpStatus: err.httpStatus,
      code: err.code,
      retryable: err.retryable,
      messageAr: err.messageAr,
      messageEn: err.messageEn,
      attempts: context?.attempts ?? err.attempts,
      modelsTried: context?.modelsTried ?? err.modelsTried,
    };
  }

  const info = extractGeminiErrorDetails(err);
  const attempts = context?.attempts ?? 1;
  const modelsTried = context?.modelsTried ?? [];

  if (info.missingApiKey || info.statusCode === 401 || info.statusCode === 403) {
    return {
      httpStatus: info.statusCode,
      code: info.apiStatus || 'PERMISSION_DENIED',
      retryable: false,
      messageAr:
        'مفتاح Gemini API غير مُعدّ أو غير مصرح له في إعدادات الخادم (Settings > Secrets). يمكنك المتابعة باستخدام المحرك المحلي (Offline) بدون فقدان أي بيانات.',
      messageEn:
        'Gemini API key is missing or unauthorized in server Settings > Secrets. You can switch to the Offline Local Engine without losing your input.',
      attempts,
      modelsTried,
    };
  }

  if (info.statusCode === 503) {
    return {
      httpStatus: 503,
      code: info.apiStatus || 'UNAVAILABLE',
      retryable: true,
      messageAr: `خدمة الذكاء الاصطناعي (Gemini) مزدحمة أو غير متاحة مؤقتاً بعد ${attempts} محاولات. تم الحفاظ على نصك وحالة العرض كما هي — يمكنك إعادة المحاولة بعد قليل أو استخدام الوضع المحلي.`,
      messageEn: `Gemini AI service is temporarily overloaded or unavailable (HTTP 503) after ${attempts} attempts. Your input and slide state have been preserved — please retry shortly or switch to Offline mode.`,
      attempts,
      modelsTried,
    };
  }

  if (info.statusCode === 429) {
    return {
      httpStatus: 429,
      code: info.apiStatus || 'RESOURCE_EXHAUSTED',
      retryable: true,
      messageAr:
        'تم تجاوز الحد المسموح لطلبات Gemini مؤقتاً (HTTP 429). يرجى الانتظار بضع ثوانٍ ثم إعادة المحاولة؛ جميع بياناتك محفوظة.',
      messageEn:
        'Gemini AI rate limit was reached temporarily (HTTP 429). Please wait a few seconds and retry; all input and presentation state are preserved.',
      attempts,
      modelsTried,
    };
  }

  if (info.statusCode === 504) {
    return {
      httpStatus: 504,
      code: info.apiStatus || 'DEADLINE_EXCEEDED',
      retryable: true,
      messageAr:
        'انتهت مهلة الاتصال بخدمة Gemini AI (HTTP 504). يرجى التحقق من اتصال الإنترنت وإعادة المحاولة.',
      messageEn:
        'Gemini AI request timed out (HTTP 504). Please check your network connection and retry.',
      attempts,
      modelsTried,
    };
  }

  if (info.statusCode === 500) {
    return {
      httpStatus: 500,
      code: info.apiStatus || 'INTERNAL',
      retryable: true,
      messageAr:
        'حدث خطأ مؤقت في خادم Gemini AI (HTTP 500). تم الاحتفاظ بمدخلاتك وحالة العرض — يرجى إعادة المحاولة.',
      messageEn:
        'Temporary internal server error from Gemini AI (HTTP 500). Your input and slide state are preserved — please retry.',
      attempts,
      modelsTried,
    };
  }

  if (info.statusCode === 400 || info.statusCode === 404) {
    return {
      httpStatus: info.statusCode,
      code: info.apiStatus || 'INVALID_ARGUMENT',
      retryable: false,
      messageAr:
        'تعذر إتمام الطلب لدى خدمة Gemini بسبب إعدادات النموذج أو صيغة المدخلات (HTTP ' +
        info.statusCode +
        '). تم الحفاظ على بياناتك.',
      messageEn:
        `Gemini AI could not process the request due to model or input configuration (HTTP ${info.statusCode}). Your input has been preserved.`,
      attempts,
      modelsTried,
    };
  }

  return {
    httpStatus: info.statusCode || 502,
    code: info.apiStatus || 'AI_ERROR',
    retryable: false,
    messageAr:
      'تعذر الاتصال بخدمة Gemini AI حالياً. تم الحفاظ على إدخالك وحالة العرض دون تغيير — يمكنك إعادة المحاولة أو استخدام المحرك المحلي.',
    messageEn:
      'Unable to reach Gemini AI right now. Your input and presentation state are preserved — please retry or use the Offline Local Engine.',
    attempts,
    modelsTried,
  };
}

/**
 * Concurrency-bounded FIFO request queue to prevent simultaneous Gemini API stampedes.
 */
export class GeminiRequestQueue {
  private activeCount = 0;
  private readonly maxConcurrent: number;
  private readonly maxQueueSize: number;
  private readonly waitQueue: Array<{
    run: () => void;
    reject: (err: Error) => void;
  }> = [];

  constructor(options?: { maxConcurrent?: number; maxQueueSize?: number }) {
    this.maxConcurrent = Math.max(1, options?.maxConcurrent ?? 1);
    this.maxQueueSize = Math.max(1, options?.maxQueueSize ?? 20);
  }

  getStats() {
    return {
      activeCount: this.activeCount,
      pendingCount: this.waitQueue.length,
    };
  }

  async enqueue<T>(
    task: () => Promise<T>,
    onQueued?: (queuePosition: number, queueLength: number) => void
  ): Promise<T> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      try {
        return await task();
      } finally {
        this.releaseNext();
      }
    }

    if (this.waitQueue.length >= this.maxQueueSize) {
      throw new GeminiApiError({
        httpStatus: 429,
        code: 'QUEUE_FULL',
        retryable: true,
        messageAr:
          'قائمة انتظار طلبات الذكاء الاصطناعي ممتلئة حالياً. يرجى الانتظار لحظات ثم المحاولة مرة أخرى.',
        messageEn:
          'The AI request queue is currently full. Please wait a moment and try again.',
        attempts: 0,
        modelsTried: [],
      });
    }

    return new Promise<T>((resolve, reject) => {
      const queuePosition = this.waitQueue.length + 1;
      const entry = {
        run: async () => {
          try {
            const res = await task();
            resolve(res);
          } catch (err) {
            reject(err);
          } finally {
            this.releaseNext();
          }
        },
        reject,
      };
      this.waitQueue.push(entry);
      if (onQueued) {
        onQueued(queuePosition, this.waitQueue.length);
      }
    });
  }

  private releaseNext() {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.waitQueue.shift();
    if (next) {
      this.activeCount += 1;
      next.run();
    }
  }
}

export const defaultGeminiQueue = new GeminiRequestQueue({
  maxConcurrent: 1,
  maxQueueSize: 20,
});

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export interface RetryFallbackOptions<T> {
  operation: 'analyze' | 'transcribe';
  primaryModel: string;
  fallbackModels: readonly string[];
  executeForModel: (model: string, attempt: number) => Promise<T>;
  maxAttempts?: number;
  fallbackMaxAttempts?: number;
  backoffDelaysMs?: readonly number[];
  queue?: GeminiRequestQueue | null;
  onStatus?: (status: AiRequestStatus) => void;
  sleep?: (ms: number) => Promise<void>;
}

export interface RetryFallbackResult<T> {
  result: T;
  modelUsed: string;
  fallbackUsed: boolean;
  attempts: number;
  modelsTried: string[];
}

/**
 * Executes a Gemini request inside the shared FIFO queue with strict exponential backoff
 * (`[1000, 2000, 4000, 8000]` ms), max 4 primary attempts on HTTP 503/429/500/504,
 * and automatic fallback to currently supported Gemini models if the primary model remains unavailable.
 */
export async function executeWithRetryAndFallback<T>(
  options: RetryFallbackOptions<T>
): Promise<RetryFallbackResult<T>> {
  const {
    operation,
    primaryModel,
    fallbackModels,
    executeForModel,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    fallbackMaxAttempts = DEFAULT_FALLBACK_MAX_ATTEMPTS,
    backoffDelaysMs = DEFAULT_BACKOFF_DELAYS_MS,
    queue = defaultGeminiQueue,
    onStatus,
    sleep = defaultSleep,
  } = options;

  const requestId = crypto.randomUUID().slice(0, 8);
  const modelsToTry = [primaryModel, ...fallbackModels.filter((m) => m && m !== primaryModel)];

  const emitStatus = (patch: Omit<AiRequestStatus, 'requestId' | 'operation' | 'primaryModel' | 'timestamp'>) => {
    if (!onStatus) return;
    onStatus({
      requestId,
      operation,
      primaryModel,
      timestamp: new Date().toISOString(),
      ...patch,
    });
  };

  const runTask = async (): Promise<RetryFallbackResult<T>> => {
    const modelsTried: string[] = [];
    let totalAttempts = 0;
    let lastError: unknown = null;

    for (let modelIdx = 0; modelIdx < modelsToTry.length; modelIdx++) {
      const model = modelsToTry[modelIdx];
      const isFallback = modelIdx > 0;
      const attemptsLimit = isFallback ? Math.max(1, Math.min(fallbackMaxAttempts, maxAttempts)) : maxAttempts;
      modelsTried.push(model);

      if (isFallback) {
        emitStatus({
          phase: 'fallback',
          model,
          attempt: 1,
          maxAttempts: attemptsLimit,
          messageAr: `تعذر استجابة ${modelsToTry[modelIdx - 1]} — جاري التحويل التلقائي إلى النموذج البديل ${model}...`,
          messageEn: `${modelsToTry[modelIdx - 1]} remains unavailable — switching automatically to fallback model ${model}...`,
        });
      }

      for (let attempt = 1; attempt <= attemptsLimit; attempt++) {
        totalAttempts += 1;

        emitStatus({
          phase: isFallback && attempt === 1 ? 'fallback' : 'calling',
          model,
          attempt,
          maxAttempts: attemptsLimit,
          messageAr:
            attempt === 1 && !isFallback
              ? `جاري التحليل عبر ${model}...`
              : `محاولة ${attempt} من ${attemptsLimit} عبر ${model}...`,
          messageEn:
            attempt === 1 && !isFallback
              ? `Processing with ${model}...`
              : `Attempt ${attempt}/${attemptsLimit} on ${model}...`,
        });

        try {
          const result = await executeForModel(model, attempt);
          emitStatus({
            phase: 'succeeded',
            model,
            attempt,
            maxAttempts: attemptsLimit,
            messageAr: isFallback
              ? `نجحت المعالجة عبر النموذج البديل (${model})`
              : `اكتملت المعالجة بنجاح (${model})`,
            messageEn: isFallback
              ? `Completed via fallback model (${model})`
              : `Completed via ${model}`,
          });
          return {
            result,
            modelUsed: model,
            fallbackUsed: isFallback,
            attempts: totalAttempts,
            modelsTried,
          };
        } catch (err) {
          lastError = err;
          const details = extractGeminiErrorDetails(err);

          // Non-retryable errors (e.g. 400, 401, 403, 404) fail fast — never retry indefinitely
          if (!details.retryable) {
            const friendly = formatFriendlyGeminiError(err, {
              attempts: totalAttempts,
              modelsTried,
            });
            emitStatus({
              phase: 'failed',
              model,
              attempt,
              maxAttempts: attemptsLimit,
              statusCode: details.statusCode,
              messageAr: friendly.messageAr,
              messageEn: friendly.messageEn,
            });
            throw new GeminiApiError(friendly);
          }

          const hasMoreAttemptsOnModel = attempt < attemptsLimit;
          const hasFallbackRemaining = modelIdx < modelsToTry.length - 1;

          if (hasMoreAttemptsOnModel) {
            const delayMs = backoffDelaysMs[Math.min(attempt - 1, backoffDelaysMs.length - 1)];
            const sec = Math.round(delayMs / 1000);
            emitStatus({
              phase: 'retrying',
              model,
              attempt,
              maxAttempts: attemptsLimit,
              delayMs,
              statusCode: details.statusCode,
              messageAr: `خطأ مؤقت (${details.statusCode}) في ${model} — إعادة المحاولة ${attempt + 1} من ${attemptsLimit} خلال ${sec} ثوانٍ...`,
              messageEn: `Temporary HTTP ${details.statusCode} from ${model} — retrying (${attempt + 1}/${attemptsLimit}) in ${sec}s...`,
            });
            await sleep(delayMs);
          } else if (hasFallbackRemaining) {
            // Exhausted max attempts on primary model; apply final backoff slot (e.g. 8s) before falling back
            const cooldownIdx = Math.min(attempt - 1, backoffDelaysMs.length - 1);
            const delayMs = backoffDelaysMs[cooldownIdx];
            const sec = Math.round(delayMs / 1000);
            const nextModel = modelsToTry[modelIdx + 1];
            emitStatus({
              phase: 'retrying',
              model,
              attempt,
              maxAttempts: attemptsLimit,
              delayMs,
              statusCode: details.statusCode,
              messageAr: `استنفدت المحاولات (${attemptsLimit}/${attemptsLimit}) على ${model} — الانتقال إلى ${nextModel} خلال ${sec} ثوانٍ...`,
              messageEn: `Primary model ${model} unavailable after ${attemptsLimit} attempts — switching to ${nextModel} in ${sec}s...`,
            });
            await sleep(delayMs);
          }
        }
      }
    }

    const friendly = formatFriendlyGeminiError(lastError, {
      attempts: totalAttempts,
      modelsTried,
    });
    emitStatus({
      phase: 'failed',
      model: modelsTried[modelsTried.length - 1] || primaryModel,
      attempt: maxAttempts,
      maxAttempts,
      statusCode: friendly.httpStatus,
      messageAr: friendly.messageAr,
      messageEn: friendly.messageEn,
    });
    throw new GeminiApiError(friendly);
  };

  if (!queue) {
    return runTask();
  }

  return queue.enqueue(runTask, (queuePosition, queueLength) => {
    emitStatus({
      phase: 'queued',
      model: primaryModel,
      attempt: 0,
      maxAttempts,
      queuePosition,
      queueLength,
      messageAr: `الطلب في قائمة الانتظار (الترتيب ${queuePosition}) لمنع التزاحم...`,
      messageEn: `Queued (#${queuePosition}) to prevent simultaneous API overload...`,
    });
  });
}

let singletonAiClient: GoogleGenAI | null = null;
export function getServerGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!singletonAiClient) {
    singletonAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return singletonAiClient;
}

// Audio transcription and TTS require v1beta (SDK >= 3.0.0 defaults to v1).
let singletonAudioAiClient: GoogleGenAI | null = null;
export function getServerGeminiAudioClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!singletonAudioAiClient) {
    singletonAudioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return singletonAudioAiClient;
}
