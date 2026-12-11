import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BASE_URL = 'https://huggingface.co/Xenova/whisper-tiny/resolve/main';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'models', 'whisper-tiny');

const FILES = [
  'config.json',
  'preprocessor_config.json',
  'tokenizer_config.json',
  'tokenizer.json',
  'vocab.json',
  'merges.txt',
  'generation_config.json',
  'special_tokens_map.json',
  'added_tokens.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_quantized.onnx',
];

async function main() {
  fs.mkdirSync(path.join(OUT_DIR, 'onnx'), { recursive: true });
  const manifest: Array<{ path: string; size: number; sha256: string }> = [];

  for (const file of FILES) {
    const url = `${BASE_URL}/${file}`;
    console.log(`Downloading ${file} from ${url}...`);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${file}: ${res.status} ${res.statusText}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const dest = path.join(OUT_DIR, file);
    fs.writeFileSync(dest, buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    manifest.push({
      path: `public/models/whisper-tiny/${file}`,
      size: buf.length,
      sha256,
    });
    console.log(`Saved ${file} (${buf.length} bytes, sha256: ${sha256.slice(0, 12)}...)`);
  }

  console.log('Manifest JSON:\n', JSON.stringify(manifest, null, 2));
}

main().catch(console.error);
