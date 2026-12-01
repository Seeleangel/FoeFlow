import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import {
  ACCEPT_ATTACHMENT_TYPES,
  extractDocxText,
  parseUploadedFile,
  type ParsedAttachment,
} from '@/lib/fileAttachmentParser';
import { applyRequirementGate, explicitWriteBypass, hasUploadedMaterial } from '@/lib/editorialRequirementsGate';
import { createEditorialSession, hashText } from '@/lib/editorialTypes';
import { runAgentLoop } from '@/lib/agentLoop';
import ConversationPanel from '@/components/generator/ConversationPanel';

describe('fileAttachmentParser & multimodal upload integration', () => {
  it('extracts headings, paragraphs, and table cells from a real .docx buffer via DecompressionStream', async () => {
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              text: '佛年讲坛第七十二期活动通知',
              heading: HeadingLevel.HEADING_1,
            }),
            new Paragraph({
              children: [
                new TextRun('主讲人：华东师范大学教育学部陈教授'),
              ],
            }),
            new Table({
              rows: [
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph('时间')] }),
                    new TableCell({ children: [new Paragraph('2026年4月18日 14:00')] }),
                  ],
                }),
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph('地点')] }),
                    new TableCell({ children: [new Paragraph('普陀校区文附楼218室')] }),
                  ],
                }),
              ],
            }),
          ],
        },
      ],
    });

    const nodeBuffer = await Packer.toBuffer(doc);
    const arrayBuffer = nodeBuffer.buffer.slice(
      nodeBuffer.byteOffset,
      nodeBuffer.byteOffset + nodeBuffer.byteLength,
    ) as ArrayBuffer;

    const text = await extractDocxText(arrayBuffer);
    expect(text).toContain('## 佛年讲坛第七十二期活动通知');
    expect(text).toContain('主讲人：华东师范大学教育学部陈教授');
    expect(text).toContain('时间 | 2026年4月18日 14:00');
    expect(text).toContain('地点 | 普陀校区文附楼218室');

    const docxFile = new File([arrayBuffer], '佛年讲坛通知.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const parsed = await parseUploadedFile(docxFile);
    expect(parsed.kind).toBe('document');
    expect(parsed.name).toBe('佛年讲坛通知.docx');
    expect(parsed.textContent).toContain('佛年讲坛第七十二期活动通知');
    expect(parsed.charCount).toBeGreaterThan(20);
  });

  it('parses .txt/.md files, compresses/reads images, and rejects legacy .doc or oversized files', async () => {
    expect(ACCEPT_ATTACHMENT_TYPES).toContain('.docx');
    expect(ACCEPT_ATTACHMENT_TYPES).toContain('image/png');

    const mdFile = new File(['# 迎新晚会策划案\n\n活动地点：大礼堂'], '策划案.md', { type: 'text/markdown' });
    const parsedMd = await parseUploadedFile(mdFile);
    expect(parsedMd.kind).toBe('document');
    expect(parsedMd.textContent).toContain('活动地点：大礼堂');
    expect(parsedMd.charCount).toBe(parsedMd.textContent?.length);

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const imgFile = new File([pngBytes], 'poster.png', { type: 'image/png' });
    const parsedImg = await parseUploadedFile(imgFile);
    expect(parsedImg.kind).toBe('image');
    expect(parsedImg.dataUrl).toMatch(/^data:image\//);

    const legacyDoc = new File(['binary'], '旧文档.doc', { type: 'application/msword' });
    await expect(parseUploadedFile(legacyDoc)).rejects.toThrow('暂不支持旧版 .doc 格式');

    const exeFile = new File(['binary'], 'setup.exe', { type: 'application/octet-stream' });
    await expect(parseUploadedFile(exeFile)).rejects.toThrow('仅支持上传 Word (.docx)');
  });

  it('unlocks write immediately without intake questions and sends multimodal content when document or image is uploaded', async () => {
    const session = createEditorialSession('upload-session');
    const docText = '【上传文档：活动方案.docx】\n时间：周五下午2点，地点：文附楼101';
    session.evidence.push({
      id: 'upload-doc-1',
      revision: 1,
      text: docText,
      contentHash: hashText(docText),
      kind: 'import',
      provenance: { documentId: 'upload:1', documentTitle: '活动方案.docx', complete: true },
      context: { scenario: 'real' },
    });
    session.evidence.push({
      id: 'm1',
      revision: 1,
      text: '请根据上传的文件内容整理并撰写公众号推文',
      contentHash: hashText('请根据上传的文件内容整理并撰写公众号推文'),
      kind: 'editor_message',
      provenance: { messageId: 'm1' },
      context: { scenario: 'real' },
    });
    session.sessionImages = [
      {
        id: 'upload-img-1',
        src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        caption: '海报截图.png',
        kind: 'uploaded',
        createdAt: Date.now(),
      },
    ];

    expect(hasUploadedMaterial(session)).toBe(true);
    expect(explicitWriteBypass(session)).toBe(true);
    const gated = applyRequirementGate(session);
    expect(gated.task.requirements).toHaveLength(0);

    let capturedTools: string[] = [];
    let capturedUserContent: unknown;
    await runAgentLoop({
      session,
      signal: new AbortController().signal,
      stream: async request => {
        capturedTools = (request.tools ?? []).map(t => t.function.name);
        capturedUserContent = request.messages.find(m => m.role === 'user')?.content;
        return {
          callId: 'c1',
          text: '已读取您上传的文档和海报截图。',
          toolCalls: [],
          usage: null,
          latencyMs: 10,
          firstTokenMs: 5,
          finishReason: 'stop',
          modelName: 'ecnu-max',
        };
      },
    });

    expect(capturedTools).toContain('write');
    expect(Array.isArray(capturedUserContent)).toBe(true);
    const parts = capturedUserContent as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    expect(parts[0].type).toBe('text');
    expect(parts[0].text).toContain('用户上传的参考文档内容');
    expect(parts[0].text).toContain('文附楼101');
    expect(parts[1].type).toBe('image_url');
    expect(parts[1].image_url?.url).toMatch(/^data:image\/png/);
  });

  it('renders attachment button in ConversationPanel, attaches file, enables send with empty input, and passes attachments to onSend', async () => {
    const onSend = vi.fn<(attachments?: ParsedAttachment[]) => void>();
    render(
      createElement(ConversationPanel, {
        sessionId: 'test-session',
        messages: [],
        runs: [],
        records: [],
        inputValue: '',
        loading: false,
        pipelineLoading: false,
        chatError: null,
        onInputChange: vi.fn(),
        onSend,
        onStop: vi.fn(),
        onRetry: vi.fn(),
        onOpenWorkspace: vi.fn(),
        onStopAction: vi.fn(),
      }),
    );

    const uploadBtn = screen.getByRole('button', { name: '上传文件或图片' });
    expect(uploadBtn).toBeTruthy();
    const sendBtn = screen.getByRole('button', { name: '发送给 AI' }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);

    const fileInput = screen.getByLabelText('选择上传文件或图片') as HTMLInputElement;
    const sampleFile = new File(['春季读书会将于本周五在文附楼举行'], '读书会素材.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [sampleFile] } });

    await waitFor(() => {
      expect(screen.getByText('读书会素材.txt')).toBeTruthy();
    });
    expect(sendBtn.disabled).toBe(false);

    fireEvent.click(sendBtn);
    await waitFor(() => {
      expect(onSend).toHaveBeenCalledTimes(1);
    });
    const sentAttachments = onSend.mock.calls[0][0];
    expect(sentAttachments).toHaveLength(1);
    expect(sentAttachments?.[0].name).toBe('读书会素材.txt');
    expect(sentAttachments?.[0].textContent).toContain('春季读书会将于本周五在文附楼举行');
  });

  it('rejects truncated .docx compressed payload and resolves bubble images from sessionImages without duplicate previewDataUrl', async () => {
    const doc = new Document({
      sections: [{ children: [new Paragraph('测试截断检测')] }],
    });
    const nodeBuffer = await Packer.toBuffer(doc);
    const corrupted = new Uint8Array(nodeBuffer);
    const view = new DataView(corrupted.buffer, corrupted.byteOffset, corrupted.byteLength);
    // Find Central Directory entry for word/document.xml and inflate compressedSize past EOF
    let cdEntryPos = -1;
    for (let pos = 0; pos <= corrupted.byteLength - 46; pos++) {
      if (view.getUint32(pos, true) === 0x02014b50) {
        const nameLen = view.getUint16(pos + 28, true);
        const name = new TextDecoder().decode(corrupted.subarray(pos + 46, pos + 46 + nameLen));
        if (name === 'word/document.xml') {
          cdEntryPos = pos;
          break;
        }
      }
    }
    if (cdEntryPos >= 0) {
      view.setUint32(cdEntryPos + 20, corrupted.byteLength + 9999, true);
    }
    const corruptedBuffer = corrupted.buffer.slice(
      corrupted.byteOffset,
      corrupted.byteOffset + corrupted.byteLength,
    ) as ArrayBuffer;
    await expect(extractDocxText(corruptedBuffer)).rejects.toThrow('Word 文档压缩数据不完整或已损坏');

    const session = createEditorialSession('dedup-img-session');
    const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    session.sessionImages = [
      {
        id: 'upload-img-att-99',
        src: sampleDataUrl,
        caption: '活动海报.jpg',
        kind: 'uploaded',
        createdAt: Date.now(),
      },
    ];
    render(
      createElement(ConversationPanel, {
        sessionId: 'dedup-img-session',
        session,
        messages: [
          {
            role: 'user',
            content: '请根据海报写推文',
            timestamp: new Date(),
            attachments: [
              {
                id: 'att-99',
                name: '活动海报.jpg',
                kind: 'image',
                mimeType: 'image/jpeg',
              },
            ],
          },
        ],
        runs: [],
        records: [],
        inputValue: '',
        loading: false,
        pipelineLoading: false,
        chatError: null,
        onInputChange: vi.fn(),
        onSend: vi.fn(),
        onStop: vi.fn(),
        onRetry: vi.fn(),
        onOpenWorkspace: vi.fn(),
        onStopAction: vi.fn(),
      }),
    );

    const imgEl = screen.getByAltText('活动海报.jpg') as HTMLImageElement;
    expect(imgEl).toBeTruthy();
    expect(imgEl.getAttribute('src')).toBe(sampleDataUrl);
  });

  it('does not truncate a ~490-char structured Markdown layout summary with blank lines, and shows exact total/remaining visible char count for genuinely long messages', () => {
    const structuredSummary = [
      '温暖风格排版已生成：',
      '',
      '**色与光**',
      '',
      '- 整体底色为暖橘和奶油米色，亮度柔和，符合十一月“天色渐冷、室内尚暖”的气质。',
      '',
      '**开篇**',
      '',
      '- 前 14 行的短句**居中排布、字号略小**，与正文明显区分，读起来像一段轻声的独白；之后在“冬月风起”处切换回正文节奏。',
      '',
      '**章节**',
      '',
      '- 五个小标题做成**暖橘色圆角标签并居中**，标签上方留足空白，让每一章都形成一次停顿。',
      '- 不使用明显分割线，靠留白和小圆点过渡，整体更柔和，避免横线带来生硬感。',
      '',
      '**引用**',
      '',
      '- “同学 趁热吃”“怕你一个人走丢”“别急 这版已经很好了”“我从食堂帮你带饭”这几句，做成**浅奶油底、左侧暖橘竖线**的卡片式处理；这些最容易被记住的话会自然吸引阅读视线。',
      '',
      '**行文**',
      '',
      '- 去掉首行缩进，段间距放宽，行距调松，长段落不显得拥挤。',
      '',
      '**文末**',
      '',
      '- 署名区（图片、文字、编辑、审核）字号收小，**右对齐、浅灰棕**，末尾加一个暖色小圆点收尾，不抢正文情绪。',
      '',
      '你可以先看看预览；如果觉得标签色偏亮，或者想换成“学院蓝+暖橘点缀”的双色方案，我再调整一版。',
    ].join('\n');

    const longBody = Array.from({ length: 32 }, (_, idx) => `第${idx + 1}段：这是用于测试超长消息折叠阈值的正文内容，包含足够的可见汉字以超过一千二百字折叠门槛。`).join('\n\n');

    render(
      createElement(ConversationPanel, {
        sessionId: 'summary-collapse-test',
        messages: [
          {
            role: 'assistant',
            content: structuredSummary,
            timestamp: new Date(Date.now() - 2000),
          },
          {
            role: 'user',
            content: longBody,
            timestamp: new Date(),
          },
        ],
        runs: [],
        records: [],
        inputValue: '',
        loading: false,
        pipelineLoading: false,
        chatError: null,
        onInputChange: vi.fn(),
        onSend: vi.fn(),
        onStop: vi.fn(),
        onRetry: vi.fn(),
        onOpenWorkspace: vi.fn(),
        onStopAction: vi.fn(),
      }),
    );

    // The ~490-char structured summary is rendered in full without being truncated
    expect(screen.getByText(/你可以先看看预览/)).toBeTruthy();

    // Only the genuinely long message (>1200 visible chars) renders the expand button with total + remaining char counts
    const expandButtons = screen.getAllByRole('button', { name: /展开全文（共 \d+ 字，剩余 \d+ 字）/ });
    expect(expandButtons).toHaveLength(1);
  });
});
