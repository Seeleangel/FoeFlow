export interface ParsedAttachment {
  id: string;
  name: string;
  kind: 'document' | 'image';
  mimeType: string;
  textContent?: string;
  charCount?: number;
  dataUrl?: string;
}

export interface ChatMessageAttachment {
  id: string;
  name: string;
  kind: 'document' | 'image';
  mimeType: string;
  charCount?: number;
  previewDataUrl?: string;
}

export const ACCEPT_ATTACHMENT_TYPES =
  '.docx,.txt,.md,.csv,.json,image/png,image/jpeg,image/webp,image/gif';

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const MAX_DOCX_XML_BYTES = 16 * 1024 * 1024;
const MAX_DOC_CHARS = 12000;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

function localNameOf(el: Element): string {
  return el.localName || el.tagName.replace(/^.*:/, '');
}

function extractInlineText(root: Element): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const name = localNameOf(el);
    if (name === 't') {
      out += el.textContent ?? '';
      return;
    }
    if (name === 'tab') {
      out += '\t';
      return;
    }
    if (name === 'br' || name === 'cr') {
      out += '\n';
      return;
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      walk(el.childNodes[i]);
    }
  };
  walk(root);
  return out;
}

function detectParagraphHeadingPrefix(pEl: Element): string {
  const descendants = pEl.getElementsByTagName('*');
  for (let i = 0; i < descendants.length; i++) {
    const el = descendants[i];
    if (localNameOf(el) === 'pStyle') {
      const val = el.getAttribute('w:val') || el.getAttribute('val') || '';
      if (/^(?:Heading|[12]$|标题)/i.test(val)) {
        return '## ';
      }
    }
  }
  return '';
}

function extractTableCellText(cellEl: Element): string {
  const cellParagraphs: string[] = [];
  for (let p = 0; p < cellEl.children.length; p++) {
    const pEl = cellEl.children[p];
    if (localNameOf(pEl) === 'p') {
      const pText = extractInlineText(pEl).trim();
      if (pText) cellParagraphs.push(pText);
    }
  }
  return cellParagraphs.join(' ');
}

function extractTableRowText(rowEl: Element): string {
  const cells: string[] = [];
  for (let c = 0; c < rowEl.children.length; c++) {
    const cellEl = rowEl.children[c];
    if (localNameOf(cellEl) === 'tc') {
      cells.push(extractTableCellText(cellEl));
    }
  }
  return cells.some(Boolean) ? cells.join(' | ') : '';
}

function extractTableBlock(tableEl: Element): string {
  const rowLines: string[] = [];
  for (let r = 0; r < tableEl.children.length; r++) {
    const rowEl = tableEl.children[r];
    if (localNameOf(rowEl) !== 'tr') continue;
    const line = extractTableRowText(rowEl);
    if (line) rowLines.push(line);
  }
  return rowLines.join('\n');
}

function findWordBodyElement(doc: Document): Element | null {
  const allElements = doc.getElementsByTagName('*');
  for (let i = 0; i < allElements.length; i++) {
    if (localNameOf(allElements[i]) === 'body') {
      return allElements[i];
    }
  }
  return doc.documentElement;
}

function parseWordDocumentXml(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const container = findWordBodyElement(doc);
  if (!container) return '';

  const blocks: string[] = [];
  for (let i = 0; i < container.children.length; i++) {
    const child = container.children[i];
    const name = localNameOf(child);
    if (name === 'p') {
      const text = extractInlineText(child).trim();
      if (text) {
        blocks.push(`${detectParagraphHeadingPrefix(child)}${text}`);
      }
    } else if (name === 'tbl') {
      const tblText = extractTableBlock(child);
      if (tblText) blocks.push(tblText);
    }
  }

  return blocks
    .join('\n\n')
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .slice(0, MAX_DOC_CHARS);
}

async function writeAndCloseStream(
  writer: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>,
  payload: Uint8Array<ArrayBuffer>,
): Promise<void> {
  try {
    await writer.write(payload);
    await writer.close();
  } catch {
    // Reader loop reports corrupted stream
  }
}

async function cancelReaderSafely(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel();
  } catch {
    // Ignore cancel errors
  }
}

async function decompressWordXml(
  targetCompression: number,
  targetCompressedBytes: Uint8Array,
): Promise<string> {
  const decoder = new TextDecoder();
  if (targetCompression === 0) {
    if (targetCompressedBytes.byteLength > MAX_DOCX_XML_BYTES) {
      throw new Error('Word 文档解压体积超出 16 MB 安全上限');
    }
    return decoder.decode(targetCompressedBytes);
  }
  if (targetCompression !== 8) {
    throw new Error(`不支持的 Word 压缩算法 (${targetCompression})`);
  }

  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const payload = new Uint8Array(targetCompressedBytes);
  const writePromise = writeAndCloseStream(writer, payload);

  const reader = ds.readable.getReader();
  const parts: string[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DOCX_XML_BYTES) {
        await cancelReaderSafely(reader);
        throw new Error('Word 文档解压体积超出 16 MB 安全上限');
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    await writePromise;
    parts.push(decoder.decode());
    return parts.join('');
  } catch (err) {
    if (err instanceof Error && err.message.includes('16 MB')) {
      throw err;
    }
    throw new Error('Word 文档压缩流已损坏，无法读取');
  }
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength < 22) {
    throw new Error('无效的 Word (.docx) 文件结构');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let eocdOffset = -1;
  const minEocdOffset = Math.max(0, bytes.byteLength - 65557);
  for (let pos = bytes.byteLength - 22; pos >= minEocdOffset; pos--) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('无效的 Word (.docx) 文件结构');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();

  let ptr = cdOffset;
  let targetCompression = -1;
  let targetCompressedBytes: Uint8Array | null = null;

  for (let i = 0; i < entryCount && ptr + 46 <= bytes.byteLength; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    if (fileName === 'word/document.xml') {
      if (localHeaderOffset + 30 > bytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error('Word 文档本地文件头损坏');
      }
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      if (dataStart + compressedSize > bytes.byteLength) {
        throw new Error('Word 文档压缩数据不完整或已损坏');
      }
      targetCompression = compressionMethod;
      targetCompressedBytes = bytes.slice(dataStart, dataStart + compressedSize);
      break;
    }

    ptr += 46 + fileNameLen + extraLen + commentLen;
  }

  if (!targetCompressedBytes) {
    throw new Error('Word 文档缺少正文内容 (word/document.xml)');
  }

  const xml = await decompressWordXml(targetCompression, targetCompressedBytes);
  return parseWordDocumentXml(xml);
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsArrayBuffer(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export async function compressUploadedImage(
  file: File,
  maxDimension = 1280,
  quality = 0.82,
): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return rawDataUrl;
  }

  return new Promise<string>(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (!width || !height) {
          resolve(rawDataUrl);
          return;
        }
        if (width > maxDimension || height > maxDimension) {
          const scale = maxDimension / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed.startsWith('data:image/') ? compressed : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

function isDocxFile(name: string, mimeType: string): boolean {
  return (
    /\.docx$/i.test(name) ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

function isPlainTextFile(name: string, mimeType: string): boolean {
  return /\.(txt|md|csv|json)$/i.test(name) || mimeType.startsWith('text/') || mimeType === 'application/json';
}

function isImageFile(name: string, mimeType: string): boolean {
  return mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name);
}

async function parseDocxAttachment(file: File, name: string): Promise<ParsedAttachment> {
  const buffer = await readFileAsArrayBuffer(file);
  const textContent = await extractDocxText(buffer);
  if (!textContent.trim()) {
    throw new Error('未能在 Word 文档中提取到可读文字');
  }
  return {
    id: crypto.randomUUID(),
    name,
    kind: 'document',
    mimeType: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    textContent,
    charCount: textContent.length,
  };
}

async function parseTextAttachment(file: File, name: string): Promise<ParsedAttachment> {
  const rawText = new TextDecoder().decode(await readFileAsArrayBuffer(file));
  const textContent = rawText.replace(CONTROL_CHARS_RE, '').trim().slice(0, MAX_DOC_CHARS);
  if (!textContent) {
    throw new Error('文件内容为空');
  }
  return {
    id: crypto.randomUUID(),
    name,
    kind: 'document',
    mimeType: file.type || 'text/plain',
    textContent,
    charCount: textContent.length,
  };
}

export async function parseUploadedFile(file: File): Promise<ParsedAttachment> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('文件超过 15 MB 大小限制');
  }

  const name = file.name || '未命名附件';
  const mime = file.type || '';
  if (/\.doc$/i.test(name) || mime === 'application/msword') {
    throw new Error('暂不支持旧版 .doc 格式，请另存为 .docx 后上传');
  }
  if (isDocxFile(name, mime)) {
    return parseDocxAttachment(file, name);
  }
  if (isPlainTextFile(name, mime)) {
    return parseTextAttachment(file, name);
  }
  if (isImageFile(name, mime)) {
    const dataUrl = await compressUploadedImage(file);
    return {
      id: crypto.randomUUID(),
      name: file.name || '截图.png',
      kind: 'image',
      mimeType: 'image/jpeg',
      dataUrl,
    };
  }

  throw new Error('仅支持上传 Word (.docx)、文本 (.txt/.md/.csv) 或图片格式');
}
