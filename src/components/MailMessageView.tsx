import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import DOMPurify from 'dompurify';
import { BookmarkPlus, ChevronLeft, Copy, Download, Eye, File, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { showToast } from '@/components/ui/toaster';
import {
  canPreviewMailAttachment,
  extractMailPlainText,
  formatMailDate,
  parseMailSender,
  type MailAttachment,
  type MailDetail,
  type MailHeader,
} from '@/lib/webMail';
import { formatBytes } from '@/lib/imageCompress';
import { saveUserArticle } from '@/lib/libraryStorage';

function buildSafeMailFragment(html: string): DocumentFragment {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'div',
      'span',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'h1',
      'h2',
      'h3',
      'h4',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'a',
    ],
    ALLOWED_ATTR: ['href', 'title', 'colspan', 'rowspan', 'scope'],
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:)/i,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  for (const link of fragment.querySelectorAll('a')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return fragment;
}

function hasVisibleHtmlContent(html: string): boolean {
  const fragment = buildSafeMailFragment(html);
  return Boolean(fragment.textContent?.trim() || fragment.querySelector('table, hr, pre, blockquote'));
}

function SafeHtmlMailBody({ html }: { html: string }) {
  const setHost = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      node.replaceChildren(buildSafeMailFragment(html));
    },
    [html],
  );
  return <div ref={setHost} className="mail-message-body" />;
}

function AttachmentPreviewButton({
  attachment,
  busy,
  previewOpen,
  isPreviewLoading,
  previewTriggerRef,
  onAttachment,
  onClosePreview,
}: {
  attachment: MailAttachment;
  busy: boolean;
  previewOpen: boolean;
  isPreviewLoading: boolean;
  previewTriggerRef: RefObject<HTMLButtonElement | null>;
  onAttachment: (attachment: MailAttachment, preview?: boolean) => void;
  onClosePreview: () => void;
}) {
  const actionLabel = previewOpen ? '收起预览' : '预览图片';
  const buttonText = isPreviewLoading ? '加载中…' : actionLabel;

  return (
    <Button
      variant="outline"
      disabled={busy}
      focusableWhenDisabled
      aria-expanded={previewOpen}
      aria-label={`${actionLabel} ${attachment.name}`}
      ref={previewOpen ? previewTriggerRef : undefined}
      onClick={() => {
        if (previewOpen) {
          onClosePreview();
          return;
        }
        onAttachment(attachment, true);
      }}
    >
      {isPreviewLoading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <Eye className="size-4" aria-hidden="true" />
      )}
      {buttonText}
    </Button>
  );
}

function AttachmentRowItem({
  attachment,
  busy,
  progress,
  previewUrl,
  errorMessage,
  previewTriggerRef,
  closeButtonRef,
  onAttachment,
  onClosePreview,
}: {
  attachment: MailAttachment;
  busy: boolean;
  progress?: { part: string; preview: boolean };
  previewUrl?: string;
  errorMessage?: string;
  previewTriggerRef: RefObject<HTMLButtonElement | null>;
  closeButtonRef: RefObject<HTMLButtonElement | null>;
  onAttachment: (attachment: MailAttachment, preview?: boolean) => void;
  onClosePreview: () => void;
}) {
  const previewOpen = Boolean(previewUrl);
  const isPreviewLoading = Boolean(progress?.preview);
  const isDownloadLoading = Boolean(progress && !progress.preview);

  return (
    <li className="px-3.5 py-3 md:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <File className="mt-0.5 size-4 shrink-0 text-stone-500" aria-hidden="true" />
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-stone-900">{attachment.name}</p>
            {attachment.size !== null && (
              <p className="mt-0.5 text-xs tabular-nums text-stone-500">{formatBytes(attachment.size)}</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPreviewMailAttachment(attachment) && (
            <AttachmentPreviewButton
              attachment={attachment}
              busy={busy}
              previewOpen={previewOpen}
              isPreviewLoading={isPreviewLoading}
              previewTriggerRef={previewTriggerRef}
              onAttachment={onAttachment}
              onClosePreview={onClosePreview}
            />
          )}
          <Button
            variant="outline"
            disabled={busy}
            focusableWhenDisabled
            aria-label={`下载 ${attachment.name}`}
            onClick={() => onAttachment(attachment)}
          >
            {isDownloadLoading ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
            {isDownloadLoading ? '下载中…' : '下载'}
          </Button>
        </div>
      </div>
      {errorMessage && (
        <p role="alert" className="mt-2 text-sm text-red-800">
          {errorMessage}
        </p>
      )}
      {progress && (
        <span role="status" className="sr-only">
          {progress.preview ? '正在加载预览' : '正在下载'} {attachment.name}
        </span>
      )}
      {previewUrl && (
        <div
          className="motion-panel-enter mt-3 rounded-lg border border-stone-200/80 bg-white p-3"
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClosePreview();
          }}
        >
          <div className="mb-2 flex justify-end">
            <Button ref={closeButtonRef} variant="ghost" onClick={onClosePreview}>
              <X className="size-4" aria-hidden="true" />
              关闭预览
            </Button>
          </div>
          <img src={previewUrl} alt={attachment.name} className="mx-auto max-h-[60vh] max-w-full rounded object-contain" />
        </div>
      )}
    </li>
  );
}

function MessageBodySection({
  detail,
  hasHtmlContent,
  busy,
  onRetry,
}: {
  detail: MailDetail;
  hasHtmlContent: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  const isTextBody = detail.body?.format === 'text' && Boolean(detail.body.content);
  let bodyContent = <p className="text-sm text-stone-600">此邮件没有可显示的正文。</p>;
  if (isTextBody) {
    bodyContent = <div className="mail-message-body whitespace-pre-wrap">{detail.body?.content}</div>;
  } else if (hasHtmlContent && detail.body) {
    bodyContent = <SafeHtmlMailBody html={detail.body.content} />;
  }

  return (
    <>
      {!detail.isRead && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700">
          <span>正文已打开，已读状态尚未同步。</span>
          <Button variant="outline" disabled={busy} onClick={onRetry}>
            重试标为已读
          </Button>
        </div>
      )}
      {detail.body?.truncated && <p className="mb-4 text-sm text-stone-600">正文较长，仅显示前 1 MB。</p>}
      {bodyContent}
      {detail.body?.format === 'html' && <p className="mt-4 text-sm text-stone-600">为保护隐私，正文不加载远程图片。</p>}
    </>
  );
}

function MessageAttachmentsSection({
  attachments,
  busy,
  attachmentProgress,
  preview,
  attachmentError,
  previewTriggerRef,
  closeButtonRef,
  onAttachment,
  onClosePreview,
}: {
  attachments: MailAttachment[];
  busy: boolean;
  attachmentProgress?: { part: string; preview: boolean };
  preview?: { url: string; part: string };
  attachmentError?: { part: string; message: string };
  previewTriggerRef: RefObject<HTMLButtonElement | null>;
  closeButtonRef: RefObject<HTMLButtonElement | null>;
  onAttachment: (attachment: MailAttachment, preview?: boolean) => void;
  onClosePreview: () => void;
}) {
  if (attachments.length === 0) return null;
  return (
    <section aria-labelledby="mail-attachments-heading" className="mt-6 border-t border-stone-200 pt-5">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="mail-attachments-heading" className="text-base font-semibold text-stone-900">
          附件
        </h2>
        <span className="text-xs font-medium tabular-nums text-stone-500">共 {attachments.length} 个文件</span>
      </div>
      <ul className="divide-y divide-stone-200/80 rounded-xl border border-stone-200 bg-stone-50/40">
        {attachments.map((attachment) => (
          <AttachmentRowItem
            key={attachment.part}
            attachment={attachment}
            busy={busy}
            progress={attachmentProgress?.part === attachment.part ? attachmentProgress : undefined}
            previewUrl={preview?.part === attachment.part ? preview.url : undefined}
            errorMessage={attachmentError?.part === attachment.part ? attachmentError.message : undefined}
            previewTriggerRef={previewTriggerRef}
            closeButtonRef={closeButtonRef}
            onAttachment={onAttachment}
            onClosePreview={onClosePreview}
          />
        ))}
      </ul>
    </section>
  );
}

function MessageArticleHeader({
  subject,
  sender,
  date,
  headingRef,
}: {
  subject: string;
  sender: string;
  date: string | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const senderInfo = useMemo(() => parseMailSender(sender), [sender]);
  const showSeparateEmail = Boolean(senderInfo.email && senderInfo.email !== senderInfo.name);

  return (
    <header className="border-b border-stone-200 px-4 py-5 md:px-7 md:py-6">
      <h1
        id="mail-message-title"
        ref={headingRef}
        tabIndex={-1}
        className="break-words rounded-sm text-xl font-bold leading-snug text-stone-900 md:text-2xl"
      >
        {subject}
      </h1>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-stone-600">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-semibold text-stone-700 ring-1 ring-stone-200/80"
          >
            {senderInfo.initial}
          </span>
          <span className="min-w-0 break-words">
            <span className="font-medium text-stone-800">{senderInfo.name}</span>
            {showSeparateEmail && <span className="ml-1.5 text-stone-400">{senderInfo.email}</span>}
          </span>
        </div>
        {date && (
          <time dateTime={date} className="tabular-nums text-stone-500">
            {formatMailDate(date)}
          </time>
        )}
      </div>
    </header>
  );
}

function MessageTopActionBar({
  subject,
  plainText,
  savedToLibrary,
  onBack,
  onMarkSaved,
}: {
  subject: string;
  plainText: string;
  savedToLibrary: boolean;
  onBack: () => void;
  onMarkSaved: (saved: boolean) => void;
}) {
  const [copiedBody, setCopiedBody] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  async function handleCopyPlainText() {
    if (!plainText) return;
    await navigator.clipboard?.writeText(plainText);
    setCopiedBody(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedBody(false);
      copyTimerRef.current = null;
    }, 1500);
    showToast('邮件正文已复制到剪贴板', 'success');
  }

  async function handleSaveToLibrary() {
    if (!plainText || savedToLibrary) return;
    onMarkSaved(true);
    try {
      await saveUserArticle({
        id: crypto.randomUUID(),
        title: subject || '邮箱来稿',
        sourceUrl: '',
        content: plainText,
        templateId: null,
        tags: ['邮箱来稿'],
        createdAt: Date.now(),
      });
      showToast('已存入工作台「我的文章」素材库', 'success');
    } catch {
      onMarkSaved(false);
      showToast('保存素材失败，请稍后重试', 'error');
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <Button variant="ghost" onClick={onBack} className="-ml-2 text-stone-700">
        <ChevronLeft className="size-4" aria-hidden="true" />
        返回收件箱
      </Button>
      {plainText && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void handleCopyPlainText()}>
            {copiedBody ? (
              <svg viewBox="0 0 24 24" className="size-4 text-green-600 motion-badge-pop" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path pathLength="1" className="motion-check-draw" d="M20 6 9 17l-5-5" />
              </svg>
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            复制正文
          </Button>
          <Button variant="outline" disabled={savedToLibrary} onClick={() => void handleSaveToLibrary()}>
            <BookmarkPlus className="size-4" aria-hidden="true" />
            存入工作台素材
          </Button>
        </div>
      )}
    </div>
  );
}

export default function MailMessageView({
  header,
  detail,
  loading,
  busy,
  error,
  preview,
  attachmentProgress,
  attachmentError,
  onBack,
  onRetry,
  onAttachment,
  onClosePreview,
}: {
  header: MailHeader;
  detail?: MailDetail;
  loading: boolean;
  busy: boolean;
  error: string;
  preview?: { url: string; part: string };
  attachmentProgress?: { part: string; preview: boolean };
  attachmentError?: { part: string; message: string };
  onBack: () => void;
  onRetry: () => void;
  onAttachment: (attachment: MailAttachment, preview?: boolean) => void;
  onClosePreview: () => void;
}) {
  const message = detail ?? header;
  const date = message.date ?? header.date;
  const heading = useRef<HTMLHeadingElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const [savedToLibrary, setSavedToLibrary] = useState(false);

  useEffect(() => {
    heading.current?.focus();
    setSavedToLibrary(false);
  }, [header.uid]);

  useEffect(() => {
    if (preview) closeButton.current?.focus();
  }, [preview]);

  const hasHtmlContent = useMemo(
    () => (detail?.body?.format === 'html' ? hasVisibleHtmlContent(detail.body.content) : false),
    [detail],
  );
  const plainText = useMemo(() => extractMailPlainText(detail), [detail]);

  function closePreview() {
    onClosePreview();
    previewTrigger.current?.focus();
  }

  return (
    <section className="mx-auto max-w-4xl" aria-labelledby="mail-message-title">
      <MessageTopActionBar
        subject={message.subject}
        plainText={detail ? plainText : ''}
        savedToLibrary={savedToLibrary}
        onBack={onBack}
        onMarkSaved={setSavedToLibrary}
      />

      <article className="rounded-xl border border-stone-200 bg-white shadow-2xs">
        <MessageArticleHeader subject={message.subject} sender={message.sender} date={date} headingRef={heading} />

        <div className="px-4 py-5 md:px-7 md:py-6">
          {error && (
            <p role="alert" className="motion-panel-enter mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {error}
            </p>
          )}
          {loading && (
            <div role="status" className="text-sm text-stone-600">
              <p>正在打开邮件…</p>
              <div className="mt-4 max-w-md space-y-3" aria-hidden="true">
                <div className="h-3 rounded bg-stone-100" />
                <div className="h-3 w-2/3 rounded bg-stone-100" />
              </div>
            </div>
          )}
          {!loading && !detail && (
            <Button variant="outline" onClick={onRetry}>
              重新打开
            </Button>
          )}
          {detail && (
            <>
              <MessageBodySection detail={detail} hasHtmlContent={hasHtmlContent} busy={busy} onRetry={onRetry} />
              <MessageAttachmentsSection
                attachments={detail.attachments}
                busy={busy}
                attachmentProgress={attachmentProgress}
                preview={preview}
                attachmentError={attachmentError}
                previewTriggerRef={previewTrigger}
                closeButtonRef={closeButton}
                onAttachment={onAttachment}
                onClosePreview={closePreview}
              />
            </>
          )}
        </div>
      </article>
    </section>
  );
}
