import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const storage = fileURLToPath(new URL('./.chat-attachments/', import.meta.url));
const renderer = fileURLToPath(new URL('./render-attachment.swift', import.meta.url));
const types = {
  'image/png': bytes => bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  'image/jpeg': bytes => bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
  'image/webp': bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  'application/pdf': bytes => bytes.toString('ascii', 0, 5) === '%PDF-',
};

export async function prepareAttachments(input) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 3) throw new Error('一次最多上传 3 个附件。');

  let textSize = 0;
  let mediaSize = 0;
  const checked = input.map(file => {
    if (typeof file?.name !== 'string' || !file.name.trim() ||
        /[\x00-\x1f\x7f/\\]/.test(file.name) || file.name.length > 200) {
      throw new Error('附件名无效。');
    }
    const { name } = file;
    if (typeof file.text === 'string') {
      if (!file.text.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(file.text)) {
        throw new Error('文本附件需要是有内容的 UTF-8 文件。');
      }
      const size = Buffer.byteLength(file.text);
      textSize += size;
      if (size > 24_000 || textSize > 48_000) throw new Error('文本附件单个最多 24 KB，合计最多 48 KB。');
      return { name, text: file.text };
    }
    if (!Object.hasOwn(types, file.mime) || typeof file.data !== 'string' ||
        file.data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(file.data)) {
      throw new Error('请上传 PNG、JPEG、WebP、PDF 或 UTF-8 文本。');
    }
    const bytes = Buffer.from(file.data, 'base64');
    if (!types[file.mime](bytes)) throw new Error(`「${name}」的文件内容与格式不符。`);
    mediaSize += bytes.length;
    if (bytes.length > 8 * 1024 ** 2 || mediaSize > 12 * 1024 ** 2) {
      throw new Error('图片和 PDF 单个最多 8 MB，合计最多 12 MB。');
    }
    return { name, mime: file.mime, bytes };
  });

  const prepared = [];
  try {
    let pages = 0;
    for (const item of checked) {
      if (!item.bytes) {
        prepared.push(item);
        continue;
      }
      const type = item.mime === 'application/pdf' ? 'pdf' : 'image';
      const file = { name: item.name, mime: item.mime, size: item.bytes.length, id: randomUUID(), type };
      prepared.push(file);
      const dir = join(storage, file.id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const original = join(dir, 'original');
      await writeFile(original, item.bytes, { mode: 0o600 });
      try {
        const result = await run('/usr/bin/swift', [renderer, original, dir, type, '8'], {
          timeout: 40_000, maxBuffer: 200_000,
        });
        const meta = JSON.parse(result.stdout);
        file.pages = meta.pages;
        if (meta.text) file.extracted = meta.text;
      } catch (error) {
        const detail = error.stderr?.trim();
        throw new Error(`「${file.name}」：${detail && detail.length < 140 ? detail : '图片或 PDF 处理失败。'}`);
      }
      pages += file.pages;
      if (pages > 12) throw new Error('一条消息的图片与 PDF 页数合计最多 12。');
    }
    return prepared;
  } catch (error) {
    await discardAttachments(prepared);
    throw error;
  }
}

export async function discardAttachments(files) {
  await Promise.all(files.filter(file => file.id).map(file =>
    rm(join(storage, file.id), { recursive: true, force: true })));
}

export function attachmentVisuals(files = []) {
  return files.flatMap(file => file.id ? Array.from({ length: file.pages }, (_, index) => ({
    label: file.type === 'pdf' ? `${file.name} 第 ${index + 1} 页` : file.name,
    path: join(storage, file.id, `${index + 1}.jpg`),
  })) : []);
}

export async function attachmentBytes(file, preview) {
  if (!file.id) return Buffer.from(file.text);
  return readFile(join(storage, file.id, preview ? '1.jpg' : 'original'));
}
