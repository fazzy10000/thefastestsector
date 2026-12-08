import { useCallback, useEffect, useRef, useState, startTransition } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import ImageExtension from '@tiptap/extension-image'
import LinkExtension from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import {
  ArrowLeft,
  Bold,
  FolderOpen,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  Loader2,
  Minus,
  Monitor,
  MousePointerClick,
  Newspaper,
  Quote,
  Save,
  Send,
  Smartphone,
  Trash2,
  BookmarkPlus,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useNewsletters } from '../../hooks/useNewsletters'
import { useArticles } from '../../hooks/useArticles'
import { useImageUpload } from '../../hooks/useImageUpload'
import { useMediaLibrary } from '../../hooks/useMediaLibrary'
import MediaPicker from '../../components/admin/MediaPicker'
import { getNewsletterSendStatus, sendNewsletterEmails } from '../../lib/sendNewsletter'
import {
  GMAIL_CLIP_LIMIT_BYTES,
  NEWSLETTER_TEMPLATES,
  compileNewsletterEmail,
  countEmbeddedBase64Images,
  utf8ByteLength,
} from '../../lib/newsletterHtml'
import { articlePath } from '../../lib/articlePath'
import type { Article, Newsletter } from '../../lib/types'

const NewsletterLinkExtension = LinkExtension.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-tfs-cta': {
        default: null,
        parseHTML: (el) => el.getAttribute('data-tfs-cta'),
        renderHTML: (attrs) => (attrs['data-tfs-cta'] ? { 'data-tfs-cta': 'true' } : {}),
      },
    }
  },
})

const NEWSLETTER_EDITOR_EXTENSIONS = [
  StarterKit,
  ImageExtension.configure({ inline: false, allowBase64: true }),
  NewsletterLinkExtension.configure({ openOnClick: false }),
  Placeholder.configure({ placeholder: 'Write this month’s Sector Sweep…' }),
]

const NEWSLETTER_EDITOR_PROPS = {
  attributes: { class: 'tiptap' },
}

export default function NewsletterEditor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { uid } = useAuth()
  const { uploadImage, uploading } = useImageUpload()
  const { createAsset } = useMediaLibrary({ autoFetch: false })
  const fileInputRef = useRef<HTMLInputElement>(null)
  const {
    getNewsletter,
    createNewsletter,
    updateNewsletter,
    fetchSubscribers,
    recipientsFor,
    customTemplates,
    createCustomTemplate,
    deleteCustomTemplate,
  } = useNewsletters()

  const [subject, setSubject] = useState('')
  const [previewText, setPreviewText] = useState('')
  const [content, setContent] = useState('<p></p>')
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [loadingDoc, setLoadingDoc] = useState(Boolean(id))
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [localDev, setLocalDev] = useState(false)
  const [sendConfigured, setSendConfigured] = useState<boolean | null>(null)
  const [sendFrom, setSendFrom] = useState('')
  const [recipientCount, setRecipientCount] = useState(0)
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop')
  const [liveSendTest, setLiveSendTest] = useState(false)
  const [testEmail, setTestEmail] = useState('')
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateDescription, setTemplateDescription] = useState('')
  const [ctaModalOpen, setCtaModalOpen] = useState(false)
  const [ctaLabel, setCtaLabel] = useState('Read the full story →')
  const [ctaUrl, setCtaUrl] = useState('https://thefastestsector.com')
  const [articleModalOpen, setArticleModalOpen] = useState(false)
  const [articleQuery, setArticleQuery] = useState('')
  const [pickerArticles, setPickerArticles] = useState<Article[]>([])
  const [loadingArticles, setLoadingArticles] = useState(false)
  const [fixingImages, setFixingImages] = useState(false)
  const { fetchArticles } = useArticles()
  const previewPaneRef = useRef<HTMLDivElement>(null)
  const insertImageRef = useRef<(file: File) => Promise<void>>(async () => {})
  const [paneWidth, setPaneWidth] = useState(0)

  const emailWidth = previewWidth === 'mobile' ? 375 : 600
  const frameWidth = paneWidth > 0 ? Math.min(emailWidth, paneWidth) : emailWidth
  const previewScale = frameWidth / emailWidth
  const frameHeight = Math.round(640 * previewScale)

  const editor = useEditor(
    {
      extensions: NEWSLETTER_EDITOR_EXTENSIONS,
      content: '<p></p>',
      editorProps: {
        ...NEWSLETTER_EDITOR_PROPS,
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []).filter((f) =>
            f.type.startsWith('image/'),
          )
          if (files.length === 0) return false
          event.preventDefault()
          files.forEach((file) => {
            void insertImageRef.current(file)
          })
          return true
        },
        handleDrop: (_view, event) => {
          const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
            f.type.startsWith('image/'),
          )
          if (files.length === 0) return false
          event.preventDefault()
          files.forEach((file) => {
            void insertImageRef.current(file)
          })
          return true
        },
      },
      onUpdate: ({ editor: ed }) => {
        const html = ed.getHTML()
        startTransition(() => setContent(html))
      },
    },
    [0],
  )

  useEffect(() => {
    getNewsletterSendStatus().then((s) => {
      setLocalDev(Boolean(s.localDev))
      setSendConfigured(s.configured)
      setSendFrom(s.from || '')
    })
  }, [])

  useEffect(() => {
    fetchSubscribers().then((list) => setRecipientCount(recipientsFor(list).length))
  }, [fetchSubscribers, recipientsFor])

  useEffect(() => {
    if (!id) {
      setLoadingDoc(false)
      return
    }
    getNewsletter(id).then((doc) => {
      if (doc) {
        setSubject(doc.subject)
        setPreviewText(doc.previewText || '')
        setContent(doc.content || '<p></p>')
        editor?.commands.setContent(doc.content || '<p></p>')
      }
      setLoadingDoc(false)
    })
  }, [id, getNewsletter, editor])

  const persist = async (status: Newsletter['status'], extra: Partial<Newsletter> = {}) => {
    const payload: Omit<Newsletter, 'id'> = {
      subject: subject.trim() || 'Untitled newsletter',
      previewText: previewText.trim(),
      content: editor?.getHTML() || content,
      edition: 'all',
      status,
      recipientCount: extra.recipientCount ?? 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sentAt: extra.sentAt ?? null,
      createdBy: uid || '',
      ...extra,
    }
    if (id) {
      const { createdAt, createdBy, ...update } = payload
      void createdAt
      void createdBy
      await updateNewsletter(id, update)
      return id
    }
    const newId = await createNewsletter(payload)
    navigate(`/admin/newsletter/edit/${newId}`, { replace: true })
    return newId
  }

  const handleSave = async () => {
    setError('')
    setNotice('')
    setSaving(true)
    try {
      await persist('draft')
      setNotice('Draft saved.')
    } catch {
      setError('Could not save draft.')
    } finally {
      setSaving(false)
    }
  }

  const handleSend = async () => {
    setError('')
    setNotice('')
    if (!subject.trim()) {
      setError('Add a subject line before sending.')
      return
    }
    const html = editor?.getHTML() || content
    if (!html || html === '<p></p>') {
      setError('Write some content before sending.')
      return
    }

    const list = recipientsFor(await fetchSubscribers())
    const testAddress = testEmail.trim().toLowerCase()
    const emails = liveSendTest && testAddress ? [testAddress] : list.map((s) => s.email)

    if (liveSendTest && !testAddress) {
      setError('Enter a test email address for live send.')
      return
    }
    if (emails.length === 0) {
      setError('No subscribers yet. The footer form is where people sign up.')
      return
    }

    const confirmed = confirm(
      liveSendTest
        ? `LIVE TEST: send a real email to ${emails.join(', ')}?`
        : `Send “${subject.trim()}” to ${emails.length} subscriber${emails.length === 1 ? '' : 's'}?`,
    )
    if (!confirmed) return

    setSending(true)
    try {
      const result = await sendNewsletterEmails({
        subject: subject.trim(),
        html,
        previewText: previewText.trim(),
        emails,
        live: liveSendTest,
      })
      if (liveSendTest) {
        setNotice(`Live test sent to ${emails.join(', ')}. The newsletter was not marked as sent to the full list.`)
        return
      }
      await persist('sent', {
        recipientCount: result.sent,
        sentAt: Date.now(),
      })
      setNotice(`Sent to ${result.sent} subscriber${result.sent === 1 ? '' : 's'}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Send failed.')
    } finally {
      setSending(false)
    }
  }

  const addLink = () => {
    const url = window.prompt('Link URL')
    if (!url) return
    editor?.chain().focus().setLink({ href: url }).run()
  }

  const insertImageFromFile = useCallback(
    async (file: File) => {
      setError('')
      try {
        const url = await uploadImage(file)
        const name = file.name.replace(/\.[^.]+$/, '')
        void createAsset({ url, name, alt: name, tags: ['newsletter'], createdBy: uid || '' })
        editor?.chain().focus().setImage({ src: url, alt: name }).run()
      } catch {
        setError('Could not add that image. Try another file or paste an image URL.')
      }
    },
    [editor, uploadImage, createAsset, uid],
  )

  useEffect(() => {
    insertImageRef.current = insertImageFromFile
  }, [insertImageFromFile])

  const fixEmbeddedImages = async () => {
    if (!editor) return
    const current = editor.getHTML()
    const matches = [...current.matchAll(/<img\b[^>]*\bsrc=(["'])(data:image\/([^;]+);base64,([^"']+))\1/gi)]
    if (matches.length === 0) return

    setFixingImages(true)
    setError('')
    try {
      let updated = current
      let converted = 0
      for (let i = 0; i < matches.length; i++) {
        const fullDataUri = matches[i][2]
        const rawExt = (matches[i][3] || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
        const ext = rawExt === 'jpeg' ? 'jpg' : rawExt || 'png'
        const base64 = matches[i][4]
        const bin = atob(base64)
        const bytes = new Uint8Array(bin.length)
        for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j)
        const mime = `image/${rawExt || 'png'}`
        const file = new File([bytes], `newsletter-image-${Date.now()}-${i + 1}.${ext}`, { type: mime })
        const url = await uploadImage(file)
        void createAsset({
          url,
          name: file.name.replace(/\.[^.]+$/, ''),
          alt: 'Newsletter image',
          tags: ['newsletter'],
          createdBy: uid || '',
        })
        updated = updated.split(fullDataUri).join(url)
        converted++
      }
      editor.commands.setContent(updated)
      setContent(updated)
      setNotice(
        `Uploaded ${converted} embedded image${converted === 1 ? '' : 's'} to the media library. Save the draft to keep the fix.`,
      )
    } catch {
      setError('Could not convert one of the embedded images. Try deleting and re-uploading it.')
    } finally {
      setFixingImages(false)
    }
  }

  const addImageUrl = () => {
    const url = window.prompt('Image URL')
    if (!url) return
    editor?.chain().focus().setImage({ src: url }).run()
  }

  const applyTemplate = (template: { html: string; subject: string; previewText: string }) => {
    if (!editor) return
    const hasContent = (editor.getText() || '').trim().length > 0
    if (hasContent && !confirm('Replace the current draft with this template?')) return
    editor.commands.setContent(template.html)
    setContent(template.html)
    if (template.subject) setSubject(template.subject)
    if (template.previewText) setPreviewText(template.previewText)
  }

  const handleSaveAsTemplate = async () => {
    const name = templateName.trim()
    if (!name) {
      setError('Give your template a name.')
      return
    }
    setSavingTemplate(true)
    setError('')
    try {
      const html = editor?.getHTML() || content
      await createCustomTemplate({
        name,
        description: templateDescription.trim() || 'Custom template',
        subject: subject.trim(),
        previewText: previewText.trim(),
        html,
      })
      setNotice('Template saved. You can reuse it from the Templates list.')
      setTemplateModalOpen(false)
      setTemplateName('')
      setTemplateDescription('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save template.')
    } finally {
      setSavingTemplate(false)
    }
  }

  const handleDeleteTemplate = async (templateId: string, name: string) => {
    if (!confirm(`Delete template “${name}”? This cannot be undone.`)) return
    try {
      await deleteCustomTemplate(templateId)
      setNotice('Template deleted.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete template.')
    }
  }

  const escapeHtmlText = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')

  const insertCtaButton = () => {
    const label = ctaLabel.trim() || 'Read more'
    const rawUrl = ctaUrl.trim()
    if (!rawUrl) return
    const href = /^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/') ? rawUrl : `https://${rawUrl}`
    editor
      ?.chain()
      .focus()
      .insertContent(`<p><a href="${escapeHtmlText(href)}" data-tfs-cta="true">${escapeHtmlText(label)}</a></p>`)
      .run()
    setCtaModalOpen(false)
  }

  const openArticlePicker = async () => {
    setArticleModalOpen(true)
    setArticleQuery('')
    if (pickerArticles.length > 0) return
    setLoadingArticles(true)
    try {
      const list = await fetchArticles({ status: 'published', limit: 30, fields: 'summary' })
      setPickerArticles(list)
    } catch {
      setError('Could not load published articles.')
    } finally {
      setLoadingArticles(false)
    }
  }

  const insertArticleCard = (article: Article) => {
    if (!editor) return
    const hasContent = (editor.getText() || '').trim().length > 0
    const url = `https://thefastestsector.com${articlePath(article)}`
    const parts: string[] = []
    if (hasContent) parts.push('<hr />')
    if (article.featuredImage) {
      parts.push(`<img src="${escapeHtmlText(article.featuredImage)}" alt="${escapeHtmlText(article.title)}" />`)
    }
    parts.push(`<h3>${escapeHtmlText(article.title)}</h3>`)
    if (article.excerpt?.trim()) {
      parts.push(`<p>${escapeHtmlText(article.excerpt.trim())}</p>`)
    }
    parts.push(`<p><a href="${escapeHtmlText(url)}" data-tfs-cta="true">Read the full story →</a></p>`)
    editor.chain().focus().insertContent(parts.join('')).run()
    setArticleModalOpen(false)
  }

  const rawDraftHtml = editor?.getHTML() || content
  const embeddedBase64Count = countEmbeddedBase64Images(rawDraftHtml)

  const previewHtml = compileNewsletterEmail(rawDraftHtml, {
    subject: subject.trim() || 'Sector Sweep — The Fastest Sector',
    previewText,
    forPreview: true,
    bannerUrl:
      typeof window !== 'undefined'
        ? `${window.location.origin}/sector-sweep-email-banner.png`
        : '/sector-sweep-email-banner.png',
  }).html

  const emailSizeBytes = utf8ByteLength(previewHtml)
  const emailSizeKb = (emailSizeBytes / 1024).toFixed(1)
  const nearClipLimit = emailSizeBytes >= 80 * 1024
  const overClipLimit = emailSizeBytes >= GMAIL_CLIP_LIMIT_BYTES - 2048

  useEffect(() => {
    const el = previewPaneRef.current
    if (!el) return
    const update = () => {
      const styles = getComputedStyle(el)
      const pad =
        (Number.parseFloat(styles.paddingLeft) || 0) + (Number.parseFloat(styles.paddingRight) || 0)
      setPaneWidth(Math.max(0, el.clientWidth - pad))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (loadingDoc) {
    return <p className="text-gray-500 text-sm">Loading…</p>
  }

  return (
    <div>
      <Link
        to="/admin/newsletter"
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        All newsletters
      </Link>

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {id ? 'Edit newsletter' : 'New newsletter'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {recipientCount} active subscriber{recipientCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || sending}
            className="inline-flex items-center gap-2 px-4 py-2.5 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save draft
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={saving || sending}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark disabled:opacity-60"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send now
          </button>
        </div>
      </div>

      {sendConfigured === false && (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {localDev
            ? 'Add RESEND_API_KEY to `.dev.vars` and restart `npm run dev`. Stay on port 5173; no Worker needed locally.'
            : 'Resend is not configured on this Worker. Run `npx wrangler secret put RESEND_API_KEY`, then send again.'}
        </div>
      )}
      {sendConfigured && (
        <div className="mb-6 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
          <p>
            Resend is connected{sendFrom ? <> · sending as <span className="font-medium">{sendFrom}</span></> : null}.
          </p>
          {/@resend\.dev\b/i.test(sendFrom) && (
            <p className="mt-1 text-amber-800">
              Test sender only: Live send test must go to the email on your Resend account
              (resend.com/settings), or to <span className="font-mono">delivered@resend.dev</span>.
              You cannot mail subscribers until thefastestsector.com is verified in Resend.
            </p>
          )}
          {localDev && (
            <p className="mt-1 text-gray-500">Stay on port 5173 — you do not need 8787 for a live test.</p>
          )}
        </div>
      )}

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {notice && <p className="mb-4 text-sm text-green-700">{notice}</p>}

      {embeddedBase64Count > 0 && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-amber-900">
            <strong>
              {embeddedBase64Count} embedded base64 image{embeddedBase64Count === 1 ? '' : 's'} detected.
            </strong>{' '}
            Gmail blocks embedded images and clips emails over 102 KB. Convert them to hosted media URLs before sending.
          </div>
          <button
            type="button"
            onClick={() => void fixEmbeddedImages()}
            disabled={fixingImages}
            className="shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-60"
          >
            {fixingImages && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Upload to media library &amp; fix
          </button>
        </div>
      )}

      <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(360px,560px)] gap-6 items-start">
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-sm font-medium text-gray-700">Templates</p>
              <button
                type="button"
                onClick={() => {
                  setTemplateName(subject.trim() || 'My template')
                  setTemplateDescription('')
                  setTemplateModalOpen(true)
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save current as template
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {NEWSLETTER_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyTemplate(t)}
                  className="text-left px-3 py-2.5 rounded-lg border border-gray-200 hover:border-primary hover:bg-red-50/40 transition-colors"
                >
                  <span className="block text-sm font-semibold text-gray-900">{t.name}</span>
                  <span className="block text-xs text-gray-500 mt-0.5">{t.description}</span>
                </button>
              ))}
            </div>
            {customTemplates.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">
                  Your templates
                </p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {customTemplates.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-stretch rounded-lg border border-gray-200 overflow-hidden hover:border-primary transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => applyTemplate(t)}
                        className="flex-1 text-left px-3 py-2.5 hover:bg-red-50/40 transition-colors min-w-0"
                      >
                        <span className="block text-sm font-semibold text-gray-900 truncate">{t.name}</span>
                        <span className="block text-xs text-gray-500 mt-0.5 truncate">
                          {t.description || 'Custom template'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTemplate(t.id, t.name)}
                        className="px-2.5 border-l border-gray-200 text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Delete template"
                        aria-label={`Delete ${t.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Subject</label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="Sector Sweep — August 2026"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Preview text</label>
            <input
              value={previewText}
              onChange={(e) => setPreviewText(e.target.value)}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="Inbox snippet after the subject"
            />
          </div>

          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 space-y-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={liveSendTest}
                onChange={(e) => setLiveSendTest(e.target.checked)}
                className="w-4 h-4 accent-[#c8102e]"
              />
              <span>
                <span className="block text-sm font-semibold text-gray-900">Live send test</span>
                <span className="block text-xs text-gray-500">
                  Deliver a real email to the address below. The full subscriber list is not mailed.
                  With beth.t@example.com, this must be your Resend-account email or delivered@resend.dev.
                </span>
              </span>
            </label>
            {liveSendTest && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Test email</label>
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  placeholder="your-resend-login@email.com or delivered@resend.dev"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Body</label>
            <div className="border border-gray-300 rounded-lg overflow-hidden bg-white">
              <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-gray-200 bg-gray-50">
                <button type="button" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Heading 2" title="Section heading (H2)">
                  <Heading2 className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Heading 3" title="Subheading (H3)">
                  <Heading3 className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().toggleBold().run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Bold" title="Bold">
                  <Bold className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().toggleItalic().run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Italic" title="Italic">
                  <Italic className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().toggleBulletList().run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="List" title="Bullet list">
                  <List className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().toggleBlockquote().run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Quote" title="Callout quote">
                  <Quote className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => editor?.chain().focus().setHorizontalRule().run()} className="p-1.5 rounded hover:bg-gray-200" aria-label="Divider" title="Divider line">
                  <Minus className="w-4 h-4" />
                </button>
                <button type="button" onClick={addLink} className="p-1.5 rounded hover:bg-gray-200" aria-label="Link" title="Text link">
                  <Link2 className="w-4 h-4" />
                </button>
                <span className="h-4 w-px bg-gray-300 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => {
                    setCtaLabel('Read the full story →')
                    setCtaUrl('https://thefastestsector.com')
                    setCtaModalOpen(true)
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200 rounded"
                  title="Insert email CTA button"
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                  Button
                </button>
                <button
                  type="button"
                  onClick={() => void openArticlePicker()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200 rounded"
                  title="Insert a published TFS article"
                >
                  <Newspaper className="w-3.5 h-3.5" />
                  Article
                </button>
                <span className="h-4 w-px bg-gray-300 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="p-1.5 rounded hover:bg-gray-200 disabled:opacity-50"
                  aria-label="Upload image"
                  title="Upload image"
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setLibraryOpen(true)}
                  className="p-1.5 rounded hover:bg-gray-200"
                  aria-label="Choose from library"
                  title="Choose from library"
                >
                  <FolderOpen className="w-4 h-4" />
                </button>
                <button type="button" onClick={addImageUrl} className="px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200 rounded">
                  Image URL
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void insertImageFromFile(file)
                    e.target.value = ''
                  }}
                />
              </div>
              <EditorContent editor={editor} className="prose max-w-none min-h-[280px]" />
            </div>
          </div>
        </div>

        <aside className="xl:sticky xl:top-6">
          <div className="tfs-email-preview rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div
              className="flex items-center justify-between px-4 py-3 border-b"
              style={{ backgroundColor: '#111111', borderColor: '#222' }}
            >
              <p className="text-sm font-semibold" style={{ color: '#f5f5f5' }}>
                Email preview
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewWidth('desktop')}
                  className="p-1.5 rounded transition-colors"
                  style={{
                    backgroundColor: previewWidth === 'desktop' ? '#333' : 'transparent',
                    color: previewWidth === 'desktop' ? '#fff' : '#999',
                  }}
                  aria-label="Desktop preview"
                >
                  <Monitor className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewWidth('mobile')}
                  className="p-1.5 rounded transition-colors"
                  style={{
                    backgroundColor: previewWidth === 'mobile' ? '#333' : 'transparent',
                    color: previewWidth === 'mobile' ? '#fff' : '#999',
                  }}
                  aria-label="Mobile preview"
                >
                  <Smartphone className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div ref={previewPaneRef} className="p-3 space-y-3" style={{ backgroundColor: '#e5e7eb' }}>
              <div
                className="rounded-lg px-3 py-2.5 shadow-sm mx-auto"
                style={{ backgroundColor: '#ffffff', width: frameWidth, maxWidth: '100%' }}
              >
                <p
                  className="text-[10px] font-bold uppercase tracking-wider mb-1"
                  style={{ color: '#9ca3af' }}
                >
                  Inbox
                </p>
                <p
                  className="text-sm font-semibold truncate"
                  style={{ color: '#111827' }}
                >
                  {subject.trim() || 'Subject line'}
                </p>
                <p className="text-xs truncate mt-0.5" style={{ color: '#6b7280' }}>
                  {previewText.trim() || 'Preview text appears here'}
                </p>
              </div>

              <div
                className={`mx-auto overflow-hidden shadow-md ${
                  previewWidth === 'mobile' ? 'rounded-[1.35rem] ring-1 ring-black/15' : 'rounded-lg'
                }`}
                style={{
                  backgroundColor: '#f4f4f4',
                  width: frameWidth,
                  height: frameHeight,
                }}
                data-preview-mode={previewWidth}
                data-preview-width={emailWidth}
              >
                <iframe
                  title="Newsletter email preview"
                  srcDoc={previewHtml}
                  className="border-0 block"
                  style={{
                    width: emailWidth,
                    height: 640,
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    backgroundColor: '#f4f4f4',
                  }}
                />
              </div>
              <p className="text-[11px] text-center" style={{ color: overClipLimit ? '#dc2626' : nearClipLimit ? '#b45309' : '#6b7280' }}>
                {previewWidth === 'mobile' ? 'Mobile · 375px' : 'Desktop · 600px'}
                {previewScale < 0.99 ? ' · scaled to fit' : ''}
                {' · '}
                {emailSizeKb} KB / 102 KB
                {overClipLimit ? ' (will clip in Gmail)' : nearClipLimit ? ' (approaching Gmail clip limit)' : ''}
              </p>
            </div>
          </div>
        </aside>
      </div>

      <MediaPicker
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        title="Insert image"
        imagesOnly
        onSelect={(asset) => {
          editor?.chain().focus().setImage({ src: asset.url, alt: asset.alt || asset.name }).run()
        }}
      />

      {ctaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <div
            className="tfs-admin-modal rounded-xl shadow-xl w-full max-w-md p-5"
            style={{ backgroundColor: '#ffffff', color: '#111827' }}
          >
            <h2 className="text-lg font-bold mb-1" style={{ color: '#111827' }}>
              Insert button
            </h2>
            <p className="text-sm mb-4" style={{ color: '#6b7280' }}>
              Renders as a bulletproof email button in Gmail, Outlook, and Apple Mail.
            </p>
            <label className="block text-sm font-medium mb-1" style={{ color: '#374151' }}>
              Button label
            </label>
            <input
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              className="w-full mb-3 px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-primary"
              style={{ backgroundColor: '#ffffff', color: '#111827', border: '1px solid #e5e7eb' }}
              placeholder="Read the full story →"
              autoFocus
            />
            <label className="block text-sm font-medium mb-1" style={{ color: '#374151' }}>
              Destination URL
            </label>
            <input
              value={ctaUrl}
              onChange={(e) => setCtaUrl(e.target.value)}
              className="w-full mb-4 px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-primary"
              style={{ backgroundColor: '#ffffff', color: '#111827', border: '1px solid #e5e7eb' }}
              placeholder="https://thefastestsector.com/..."
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCtaModalOpen(false)}
                className="px-4 py-2 text-sm rounded-lg"
                style={{ border: '1px solid #e5e7eb', color: '#374151', backgroundColor: '#ffffff' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={insertCtaButton}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary text-white rounded-lg"
              >
                Insert button
              </button>
            </div>
          </div>
        </div>
      )}

      {articleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <div
            className="tfs-admin-modal rounded-xl shadow-xl w-full max-w-lg p-5 max-h-[80vh] flex flex-col"
            style={{ backgroundColor: '#ffffff', color: '#111827' }}
          >
            <h2 className="text-lg font-bold mb-1" style={{ color: '#111827' }}>
              Insert published article
            </h2>
            <p className="text-sm mb-3" style={{ color: '#6b7280' }}>
              Drops in the cover photo, headline, summary, and a “Read the full story” button you can edit.
            </p>
            <input
              value={articleQuery}
              onChange={(e) => setArticleQuery(e.target.value)}
              className="w-full mb-3 px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-primary"
              style={{ backgroundColor: '#ffffff', color: '#111827', border: '1px solid #e5e7eb' }}
              placeholder="Filter articles by title…"
              autoFocus
            />
            <div className="flex-1 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-lg mb-4">
              {loadingArticles ? (
                <p className="p-4 text-sm text-gray-500 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading articles…
                </p>
              ) : (
                pickerArticles
                  .filter((a) =>
                    !articleQuery.trim()
                      ? true
                      : a.title.toLowerCase().includes(articleQuery.trim().toLowerCase()),
                  )
                  .map((article) => (
                    <button
                      key={article.id}
                      type="button"
                      onClick={() => insertArticleCard(article)}
                      className="w-full text-left px-3 py-2.5 hover:bg-gray-50 flex items-center gap-3 transition-colors"
                    >
                      {article.featuredImage ? (
                        <img
                          src={article.featuredImage}
                          alt=""
                          className="w-14 h-10 object-cover rounded shrink-0 bg-gray-100"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-gray-900 truncate">
                          {article.title}
                        </span>
                        {article.excerpt ? (
                          <span className="block text-xs text-gray-500 truncate mt-0.5">
                            {article.excerpt}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  ))
              )}
              {!loadingArticles && pickerArticles.length === 0 && (
                <p className="p-4 text-sm text-gray-500">No published articles found.</p>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setArticleModalOpen(false)}
                className="px-4 py-2 text-sm rounded-lg"
                style={{ border: '1px solid #e5e7eb', color: '#374151', backgroundColor: '#ffffff' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {templateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <div
            className="tfs-admin-modal rounded-xl shadow-xl w-full max-w-md p-5"
            style={{ backgroundColor: '#ffffff', color: '#111827' }}
          >
            <h2 className="text-lg font-bold mb-1" style={{ color: '#111827' }}>
              Save as template
            </h2>
            <p className="text-sm mb-4" style={{ color: '#6b7280' }}>
              Stores the current subject, preview text, and body so you can reuse it later.
            </p>
            <label className="block text-sm font-medium mb-1" style={{ color: '#374151' }}>
              Name
            </label>
            <input
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              className="w-full mb-3 px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-primary"
              style={{
                backgroundColor: '#ffffff',
                color: '#111827',
                border: '1px solid #e5e7eb',
              }}
              placeholder="e.g. Monthly F1 wrap"
              autoFocus
            />
            <label className="block text-sm font-medium mb-1" style={{ color: '#374151' }}>
              Description (optional)
            </label>
            <input
              value={templateDescription}
              onChange={(e) => setTemplateDescription(e.target.value)}
              className="w-full mb-4 px-3 py-2 rounded-lg text-sm focus:outline-none focus:border-primary"
              style={{
                backgroundColor: '#ffffff',
                color: '#111827',
                border: '1px solid #e5e7eb',
              }}
              placeholder="Short note for your team"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="px-4 py-2 text-sm rounded-lg"
                style={{ border: '1px solid #e5e7eb', color: '#374151', backgroundColor: '#ffffff' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAsTemplate()}
                disabled={savingTemplate}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary text-white rounded-lg disabled:opacity-60"
              >
                {savingTemplate ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookmarkPlus className="w-4 h-4" />}
                Save template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
