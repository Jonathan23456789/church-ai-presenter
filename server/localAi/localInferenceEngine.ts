// © 2026 Jonathan. All Rights Reserved.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { getSetting } from '../presentationState';
import { assertOutboundAllowed, isLoopbackUrl } from './offlinePolicyManager';

export type LocalRuntimeType = 'llama_cpp' | 'ollama' | 'onnx';

export interface LocalModelRecord {
  id: string;
  name: string;
  format: 'gguf' | 'onnx';
  filePath: string;
  sizeBytes: number;
  sha256: string;
  runtimeType: LocalRuntimeType;
  quantization: string;
  contextLength: number;
  status: 'registered' | 'loading' | 'ready' | 'unloaded' | 'error';
  verifiedAt: string | null;
  smokeTestPassed: boolean;
  lastLatencyMs: number;
  lastError: string;
  isActive: boolean;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LocalInferenceConfig {
  contextSize: number;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  ollamaHost: string;
  llamaCliPath: string;
}

export interface LocalInferenceRequest {
  model: LocalModelRecord;
  prompt: string;
  systemPrompt?: string;
  config?: Partial<LocalInferenceConfig>;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
}

export interface LocalInferenceResponse {
  ok: boolean;
  code:
    | 'OK'
    | 'NO_LOCAL_LLM_INSTALLED'
    | 'MODEL_NOT_LOADED'
    | 'RUNTIME_UNAVAILABLE'
    | 'ABORTED'
    | 'TIMEOUT'
    | 'INVALID_RESPONSE';
  text: string;
  latencyMs: number;
  runtimeUsed: string;
  modelName: string;
  errorAr: string;
  errorEn: string;
}

export function getLocalInferenceConfig(): LocalInferenceConfig {
  const ctx = Math.max(512, Math.min(32768, Number(getSetting('local_ai_context_size', '2048')) || 2048));
  const maxTok = Math.max(32, Math.min(4096, Number(getSetting('local_ai_max_tokens', '384')) || 384));
  const temp = Math.max(0, Math.min(1.5, Number(getSetting('local_ai_temperature', '0.25')) || 0.25));
  const timeoutMs = Math.max(1000, Math.min(120000, Number(getSetting('local_ai_timeout_ms', '20000')) || 20000));
  const rawHost = getSetting('local_ai_ollama_host', process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').trim();
  const ollamaHost = isLoopbackUrl(rawHost) ? rawHost.replace(/\/+$/, '') : 'http://127.0.0.1:11434';
  const llamaCliPath = getSetting('local_ai_llama_cli_path', process.env.LLAMA_CLI_PATH || 'llama-cli').trim() || 'llama-cli';

  return {
    contextSize: ctx,
    maxTokens: maxTok,
    temperature: temp,
    timeoutMs,
    ollamaHost,
    llamaCliPath,
  };
}

function runLlamaCli(params: {
  bin: string;
  modelPath: string;
  prompt: string;
  systemPrompt?: string;
  config: LocalInferenceConfig;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
}): Promise<LocalInferenceResponse> {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    if (!fs.existsSync(params.modelPath)) {
      resolve({
        ok: false,
        code: 'MODEL_NOT_LOADED',
        text: '',
        latencyMs: Date.now() - startedAt,
        runtimeUsed: 'llama_cpp',
        modelName: params.modelPath,
        errorAr: 'ملف النموذج المحلي (.gguf) غير موجود على القرص.',
        errorEn: `Local GGUF model file does not exist: ${params.modelPath}`,
      });
      return;
    }

    if (params.signal?.aborted) {
      resolve({
        ok: false,
        code: 'ABORTED',
        text: '',
        latencyMs: 0,
        runtimeUsed: 'llama_cpp',
        modelName: params.modelPath,
        errorAr: 'تم إيقاف التوليد المحلي بواسطة المشغل.',
        errorEn: 'Local inference was aborted before start.',
      });
      return;
    }

    const fullPrompt = params.systemPrompt
      ? `${params.systemPrompt.trim()}\n\nUser: ${params.prompt}\nAssistant:`
      : params.prompt;

    const args = [
      '-m',
      params.modelPath,
      '-c',
      String(params.config.contextSize),
      '-n',
      String(params.config.maxTokens),
      '--temp',
      String(params.config.temperature),
      '--no-display-prompt',
      '-p',
      fullPrompt,
    ];

    let finished = false;
    let timedOut = false;

    const child = execFile(
      params.bin,
      args,
      {
        timeout: params.config.timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);

        if (params.signal?.aborted) {
          resolve({
            ok: false,
            code: 'ABORTED',
            text: '',
            latencyMs: Date.now() - startedAt,
            runtimeUsed: 'llama_cpp',
            modelName: params.modelPath,
            errorAr: 'تم إلغاء الاستنتاج المحلي بناءً على طلب المستخدم.',
            errorEn: 'Local llama.cpp generation aborted by user.',
          });
          return;
        }

        if (timedOut) {
          resolve({
            ok: false,
            code: 'TIMEOUT',
            text: '',
            latencyMs: Date.now() - startedAt,
            runtimeUsed: 'llama_cpp',
            modelName: params.modelPath,
            errorAr: `انتهت مهلة التوليد المحلي (${params.config.timeoutMs} مللي ثانية).`,
            errorEn: `Local llama.cpp inference timed out after ${params.config.timeoutMs}ms.`,
          });
          return;
        }

        if (err) {
          const code = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'RUNTIME_UNAVAILABLE' : 'INVALID_RESPONSE';
          resolve({
            ok: false,
            code,
            text: '',
            latencyMs: Date.now() - startedAt,
            runtimeUsed: 'llama_cpp',
            modelName: params.modelPath,
            errorAr:
              code === 'RUNTIME_UNAVAILABLE'
                ? 'محرك التشغيل المحلي (llama-cli / llama.cpp) غير مثبت على هذا الجهاز.'
                : `تعذر إتمام الاستنتاج المحلي عبر llama.cpp: ${stderr || err.message}`,
            errorEn:
              code === 'RUNTIME_UNAVAILABLE'
                ? `Local runtime binary "${params.bin}" is not installed on this machine.`
                : `llama.cpp execution error: ${(stderr || err.message).slice(0, 240)}`,
          });
          return;
        }

        const text = String(stdout || '').trim();
        if (!text) {
          resolve({
            ok: false,
            code: 'INVALID_RESPONSE',
            text: '',
            latencyMs: Date.now() - startedAt,
            runtimeUsed: 'llama_cpp',
            modelName: params.modelPath,
            errorAr: 'أعاد المحرك المحلي مخرجاً فارغاً.',
            errorEn: 'llama.cpp returned empty output.',
          });
          return;
        }

        params.onToken?.(text);
        resolve({
          ok: true,
          code: 'OK',
          text,
          latencyMs: Date.now() - startedAt,
          runtimeUsed: 'llama_cpp',
          modelName: params.modelPath,
          errorAr: '',
          errorEn: '',
        });
      }
    );

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore kill error
      }
    }, params.config.timeoutMs + 100);

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore kill error
      }
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runLoopbackOllama(params: {
  modelTag: string;
  prompt: string;
  systemPrompt?: string;
  config: LocalInferenceConfig;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
}): Promise<LocalInferenceResponse> {
  const startedAt = Date.now();
  const endpoint = `${params.config.ollamaHost}/api/chat`;

  // Enforce strict offline loopback policy
  assertOutboundAllowed({
    url: endpoint,
    category: 'local_loopback_llm',
    source: 'localInferenceEngine.ollama',
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('TIMEOUT')), params.config.timeoutMs);
  const onExternalAbort = () => controller.abort(new Error('USER_ABORTED'));
  params.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const messages: Array<{ role: string; content: string }> = [];
    if (params.systemPrompt) messages.push({ role: 'system', content: params.systemPrompt });
    messages.push({ role: 'user', content: params.prompt });

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: params.modelTag,
        messages,
        stream: true,
        options: {
          num_ctx: params.config.contextSize,
          num_predict: params.config.maxTokens,
          temperature: params.config.temperature,
        },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => resp.statusText);
      return {
        ok: false,
        code: 'RUNTIME_UNAVAILABLE',
        text: '',
        latencyMs: Date.now() - startedAt,
        runtimeUsed: 'ollama_loopback',
        modelName: params.modelTag,
        errorAr: `خادم Ollama المحلي أعاد خطأ HTTP ${resp.status}.`,
        errorEn: `Local Ollama server returned HTTP ${resp.status}: ${errText.slice(0, 180)}`,
      };
    }

    let assembled = '';
    if (resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed) as { message?: { content?: string }; response?: string };
            const piece = parsed.message?.content ?? parsed.response ?? '';
            if (piece) {
              assembled += piece;
              params.onToken?.(piece);
            }
          } catch {
            // ignore malformed stream line
          }
        }
      }
    }

    const clean = assembled.trim();
    if (!clean) {
      return {
        ok: false,
        code: 'INVALID_RESPONSE',
        text: '',
        latencyMs: Date.now() - startedAt,
        runtimeUsed: 'ollama_loopback',
        modelName: params.modelTag,
        errorAr: 'استجابة Ollama المحلية فارغة.',
        errorEn: 'Local Ollama returned an empty response.',
      };
    }

    return {
      ok: true,
      code: 'OK',
      text: clean,
      latencyMs: Date.now() - startedAt,
      runtimeUsed: 'ollama_loopback',
      modelName: params.modelTag,
      errorAr: '',
      errorEn: '',
    };
  } catch (err) {
    if (params.signal?.aborted) {
      return {
        ok: false,
        code: 'ABORTED',
        text: '',
        latencyMs: Date.now() - startedAt,
        runtimeUsed: 'ollama_loopback',
        modelName: params.modelTag,
        errorAr: 'تم إيقاف الاستنتاج المحلي.',
        errorEn: 'Local Ollama generation aborted by operator.',
      };
    }
    const isTimeout = err instanceof Error && String(err.message).includes('TIMEOUT');
    return {
      ok: false,
      code: isTimeout ? 'TIMEOUT' : 'RUNTIME_UNAVAILABLE',
      text: '',
      latencyMs: Date.now() - startedAt,
      runtimeUsed: 'ollama_loopback',
      modelName: params.modelTag,
      errorAr: isTimeout
        ? 'انتهت مهلة التوليد من النموذج المحلي.'
        : 'خدمة Ollama المحلية غير مشغلة على الجهاز (127.0.0.1:11434).',
      errorEn: isTimeout
        ? `Local Ollama timed out after ${params.config.timeoutMs}ms`
        : `Local Ollama runtime unavailable at ${params.config.ollamaHost}: ${(err as Error).message}`,
    };
  } finally {
    clearTimeout(timeout);
    params.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function runLocalInference(req: LocalInferenceRequest): Promise<LocalInferenceResponse> {
  if (req.signal?.aborted) {
    return {
      ok: false,
      code: 'ABORTED',
      text: '',
      latencyMs: 0,
      runtimeUsed: req.model.runtimeType,
      modelName: req.model.name,
      errorAr: 'تم إيقاف التوليد بناءً على طلب المستخدم.',
      errorEn: 'Local inference aborted before start.',
    };
  }

  const cfg = {
    ...getLocalInferenceConfig(),
    ...(req.config || {}),
  };

  if (req.model.runtimeType === 'ollama') {
    const modelTag = String(req.model.metadata?.ollamaTag || req.model.name || '').trim();
    return runLoopbackOllama({
      modelTag,
      prompt: req.prompt,
      systemPrompt: req.systemPrompt,
      config: cfg,
      signal: req.signal,
      onToken: req.onToken,
    });
  }

  if (req.model.runtimeType === 'llama_cpp') {
    return runLlamaCli({
      bin: cfg.llamaCliPath,
      modelPath: req.model.filePath,
      prompt: req.prompt,
      systemPrompt: req.systemPrompt,
      config: cfg,
      signal: req.signal,
      onToken: req.onToken,
    });
  }

  return {
    ok: false,
    code: 'RUNTIME_UNAVAILABLE',
    text: '',
    latencyMs: 0,
    runtimeUsed: req.model.runtimeType,
    modelName: req.model.name,
    errorAr: 'هذا التنسيق مخصص للترجمة أو المهام المحددة وليس لتوليد المحادثات النصية الحرة.',
    errorEn: `Runtime "${req.model.runtimeType}" is not a generative chat LLM runtime.`,
  };
}
