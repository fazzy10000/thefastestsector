import { useState, useEffect, useCallback, useRef, startTransition } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import ImageExtension from '@tiptap/extension-image'
import LinkExtension from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import { VideoExtension } from '../../components/admin/VideoExtension'
import { useArticles } from '../../hooks/useArticles'
import { useAuthors } from '../../hooks/useAuthors'
import { useAuth } from '../../hooks/useAuth'
import { useImageUpload } from '../../hooks/useImageUpload'
import { useSEO } from '../../hooks/useSEO'
import { useVersions } from '../../hooks/useVersions'
import { isVideoFile, isVideoUrl, MEDIA_ACCEPT } from '../../lib/mediaFiles'
import { CATEGORY_LABELS, CONTENT_TYPE_LABELS } from '../../lib/types'
import type { Article, Category, ContentType } from '../../lib/types'
import SEOPanel from '../../components/admin/SEOPanel'
import ImageTools from '../../components/admin/ImageTools'
import MediaPicker from '../../components/admin/MediaPicker'
import { useMediaLibrary } from '../../hooks/useMediaLibrary'
import { articlePath } from '../../lib/articlePath'
import {
  Save,
  Eye,
  Image,
  Bold,
  Italic,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Quote,
  Link2,
  Undo,
  Redo,
  Upload,
  ArrowLeft,
  SlidersHorizontal,
  History,
  CalendarClock,
  RotateCcw,
  ExternalLink,
  FolderOpen,
  ClipboardCheck,
} from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '../../lib/datetimeLocal'
import { slugify, slugifyDraft } from '../../lib/slug'

type ArticleStatus = Article['status']

const ARTICLE_EDITOR_EXTENSIONS = [
  StarterKit,
  ImageExtension,
  VideoExtension,
  LinkExtension.configure({ openOnClick: false }),
  Placeholder.configure({ placeholder: 'Start writing your article...' }),
]

export default function ArticleEditor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { getArticle, createArticle, updateArticle } = useArticles()
  const { authors } = useAuthors()
  const { user, uid, can } = useAuth()
  const canPublish = can('publish_article')
  const { uploadImage, uploading } = useImageUpload()
  const { createAsset } = useMediaLibrary({ autoFetch: false })
  const { versions, fetchVersions, saveVersion } = useVersions(id)
  const { overrides, saveOverride } = useSEO()
  const isEditing = Boolean(id)

  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [excerpt, setExcerpt] = useState('')
  const [category, setCategory] = useState<Category>('formula-1')
  const [contentType, setContentType] = useState<ContentType>('news')
  const [tags, setTags] = useState('')
  const [author, setAuthor] = useState('')
  const [authorId, setAuthorId] = useState('')
  const [editorName, setEditorName] = useState('')
  const [editorId, setEditorId] = useState('')
  const [reviewedBy, setReviewedBy] = useState('')
  const [reviewedById, setReviewedById] = useState('')
  const [reviewedAt, setReviewedAt] = useState<number | null>(null)
  const [featuredImage, setFeaturedImage] = useState('')
  const [status, setStatus] = useState<ArticleStatus>('draft')
  const [featured, setFeatured] = useState(false)
  const [scheduledAt, setScheduledAt] = useState<string>('')
  const [publishedAt, setPublishedAt] = useState<number | null>(null)
  const [createdAt, setCreatedAt] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')
  const [autoSaveNote, setAutoSaveNote] = useState('')
  const [dirty, setDirty] = useState(false)
  const [loadingArticle, setLoadingArticle] = useState(!!id)
  const [focusKeyphrase, setFocusKeyphrase] = useState('')
  const [metaTitle, setMetaTitle] = useState('')
  const [metaDescription, setMetaDescription] = useState('')
  const [seoNoIndex, setSeoNoIndex] = useState(false)
  const [showImageTools, setShowImageTools] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [contentHtml, setContentHtml] = useState('')
  const [mediaPickerFor, setMediaPickerFor] = useState<'featured' | 'content' | null>(null)

  const savingRef = useRef(false)
  const ignoreChangesRef = useRef(true)
  const handleSaveRef = useRef<(
    saveStatus?: ArticleStatus,
    options?: { auto?: boolean },
  ) => Promise<void>>(async () => {})

  const editor = useEditor(
    {
      extensions: ARTICLE_EDITOR_EXTENSIONS,
      content: '',
      onUpdate: ({ editor: ed }) => {
        const html = ed.getHTML()
        startTransition(() => setContentHtml(html))
      },
    },
    [0],
  )

  useEffect(() => {
    if (id) {
      ignoreChangesRef.current = true
      getArticle(id).then((article) => {
        if (article) {
          setTitle(article.title)
          setSlug(article.slug)
          setExcerpt(article.excerpt)
          setCategory(article.category)
          setContentType(article.contentType || 'news')
          setTags(article.tags.join(', '))
          setAuthor(article.author)
          setAuthorId(article.authorId || '')
          setEditorName(article.editor || '')
          setEditorId(article.editorId || '')
          setReviewedBy(article.reviewedBy || '')
          setReviewedById(article.reviewedById || '')
          setReviewedAt(article.reviewedAt ?? null)
          setFeaturedImage(article.featuredImage)
          setStatus(article.status)
          setFeatured(article.featured)
          setPublishedAt(article.publishedAt ?? null)
          setCreatedAt(article.createdAt ?? null)
          setScheduledAt(
            article.scheduledAt ? toDatetimeLocalValue(article.scheduledAt) : '',
          )
          editor?.commands.setContent(article.content)
          setContentHtml(article.content)
        }
        setDirty(false)
        setLoadingArticle(false)
        requestAnimationFrame(() => {
          ignoreChangesRef.current = false
        })
      })
      fetchVersions()
    } else {
      ignoreChangesRef.current = false
    }
  }, [id, getArticle, editor, fetchVersions])

  useEffect(() => {
    if (!id) return
    const override = overrides[id]
    if (!override) return
    ignoreChangesRef.current = true
    setMetaTitle(override.metaTitle || '')
    setMetaDescription(override.metaDescription || '')
    setFocusKeyphrase(override.focusKeyphrase || '')
    setSeoNoIndex(Boolean(override.noIndex))
    requestAnimationFrame(() => {
      ignoreChangesRef.current = false
    })
  }, [id, overrides])

  useEffect(() => {
    if (!saveSuccess) return
    const timer = window.setTimeout(() => setSaveSuccess(''), 3000)
    return () => window.clearTimeout(timer)
  }, [saveSuccess])

  useEffect(() => {
    if (!autoSaveNote) return
    const timer = window.setTimeout(() => setAutoSaveNote(''), 4000)
    return () => window.clearTimeout(timer)
  }, [autoSaveNote])

  useEffect(() => {
    if (!isEditing && title) {
      setSlug(slugify(title))
    }
  }, [title, isEditing])

  useEffect(() => {
    if (loadingArticle || ignoreChangesRef.current) return
    setDirty(true)
  }, [
    title,
    slug,
    excerpt,
    contentHtml,
    category,
    contentType,
    tags,
    author,
    authorId,
    editorName,
    featuredImage,
    featured,
    scheduledAt,
    focusKeyphrase,
    metaTitle,
    metaDescription,
    seoNoIndex,
    loadingArticle,
  ])

  const handleImageUpload = useCallback(async (file: File, target: 'featured' | 'content') => {
    if (target === 'featured' && isVideoFile(file)) {
      setSaveError('Featured media must be an image or GIF, not a video.')
      return
    }
    const url = await uploadImage(file)
    const name = file.name.replace(/\.[^.]+$/, '')
    void createAsset({
      url,
      name,
      alt: name,
      tags: isVideoUrl(url) ? ['video'] : [],
      createdBy: uid || '',
    })
    if (target === 'featured') {
      setFeaturedImage(url)
    } else if (editor) {
      if (isVideoUrl(url)) {
        editor.chain().focus().setVideo({ src: url }).run()
      } else {
        editor.chain().focus().setImage({ src: url, alt: name }).run()
      }
    }
  }, [uploadImage, editor, createAsset, uid])

  const handleSave = async (saveStatus?: ArticleStatus, options?: { auto?: boolean }) => {
    const isAuto = options?.auto === true
    if (!editor) return
    if (!title.trim()) {
      if (!isAuto) setSaveError('Please add a title before saving.')
      return
    }
    if (savingRef.current) return

    savingRef.current = true
    setSaving(true)
    if (!isAuto) {
      setSaveError('')
      setSaveSuccess('')
    }

    let finalStatus = saveStatus || status
    if (!canPublish) {
      if (finalStatus === 'published' || finalStatus === 'scheduled') {
        if (!isAuto) {
          setSaveError('Only editors and admins can publish or schedule articles.')
        }
        savingRef.current = false
        setSaving(false)
        return
      }
      // Authors saving content on a live piece must not unpublish it.
      if (status === 'published' || status === 'scheduled') {
        finalStatus = status
      } else if (saveStatus === 'ready_for_review') {
        finalStatus = 'ready_for_review'
      } else if (saveStatus === 'draft') {
        finalStatus = 'draft'
      } else {
        // Plain save: keep ready_for_review if already submitted, otherwise draft
        finalStatus = status === 'ready_for_review' ? 'ready_for_review' : 'draft'
      }
    }

    const now = Date.now()
    const completingReview =
      !isAuto &&
      canPublish &&
      status === 'ready_for_review' &&
      (finalStatus === 'published' || finalStatus === 'scheduled' || finalStatus === 'draft')
    const reviewerName = user?.displayName || user?.email || ''
    const nextReviewedBy = completingReview ? reviewerName : reviewedBy
    const nextReviewedAt = completingReview ? now : reviewedAt
    // Public “Edited by” credit when empty and a review was just completed
    const nextEditorName =
      completingReview && !editorName.trim() && reviewerName ? reviewerName : editorName.trim()

    const scheduledTimestamp =
      finalStatus === 'scheduled' ? fromDatetimeLocalValue(scheduledAt) : null
    if (finalStatus === 'scheduled' && scheduledTimestamp == null) {
      if (!isAuto) setSaveError('Choose a date and time to schedule this article.')
      savingRef.current = false
      setSaving(false)
      return
    }

    // Manual saves create history entries; autosave does not (avoids flooding versions).
    if (!isAuto && isEditing && id) {
      const editedBy = user?.email || user?.displayName || 'demo'
      await saveVersion({
        content: editor.getHTML(),
        title: title.trim(),
        excerpt: excerpt.trim(),
        editedBy,
        editedAt: now,
      })
    }

    const preserveLiveStatus =
      !canPublish && (status === 'published' || status === 'scheduled')

    const nextPublishedAt =
      finalStatus === 'published'
        ? status === 'published' && publishedAt
          ? publishedAt
          : now
        : null

    const data: Omit<Article, 'id'> = {
      title: title.trim(),
      slug: slug || slugify(title),
      excerpt: excerpt.trim(),
      content: editor.getHTML(),
      featuredImage,
      category,
      contentType,
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      author: author.trim(),
      authorId,
      editor: nextEditorName,
      editorId,
      reviewedBy: nextReviewedBy,
      reviewedById: completingReview ? uid : reviewedById,
      reviewedAt: nextReviewedAt,
      status: finalStatus,
      featured,
      scheduledAt: scheduledTimestamp,
      createdAt: createdAt ?? now,
      updatedAt: now,
      publishedAt: nextPublishedAt,
    }

    try {
      let articleId = id
      if (isEditing && id) {
        const { createdAt: _, ...updateData } = data
        if (preserveLiveStatus) {
          const { publishedAt: _p, scheduledAt: _s, ...contentOnly } = updateData
          await updateArticle(id, contentOnly as Partial<Article>)
        } else if (status === 'published' && finalStatus === 'published') {
          const { publishedAt: _p, ...withoutRepublish } = updateData
          await updateArticle(id, withoutRepublish as Partial<Article>)
        } else {
          await updateArticle(id, updateData as Partial<Article>)
        }
      } else {
        articleId = await createArticle(data)
        setCreatedAt(data.createdAt)
      }

      if (articleId) {
        await saveOverride(articleId, {
          metaTitle: metaTitle.trim(),
          metaDescription: metaDescription.trim(),
          focusKeyphrase: focusKeyphrase.trim(),
          noIndex: seoNoIndex,
        })
      }

      ignoreChangesRef.current = true
      setStatus(finalStatus)
      setReviewedBy(nextReviewedBy)
      setReviewedById(completingReview ? uid : reviewedById)
      setReviewedAt(nextReviewedAt)
      setEditorName(nextEditorName)
      if (finalStatus === 'published') setPublishedAt(nextPublishedAt)
      setDirty(false)
      requestAnimationFrame(() => {
        ignoreChangesRef.current = false
      })

      if (isAuto) {
        setAutoSaveNote('Autosaved')
      } else {
        setSaveSuccess(
          finalStatus === 'published'
            ? 'Published. You can keep editing.'
            : finalStatus === 'scheduled'
              ? 'Scheduled. You can keep editing.'
              : finalStatus === 'ready_for_review'
                ? 'Saved — still in review.'
                : 'Saved.',
        )
      }

      if (!isEditing && articleId) {
        navigate(`/admin/edit/${articleId}`, { replace: true })
      } else if (!isAuto && isEditing && id) {
        void fetchVersions()
      }
    } catch (err) {
      console.error('Error saving article:', err)
      const message = err instanceof Error ? err.message : 'Failed to save article'
      if (isAuto) {
        setAutoSaveNote('Autosave failed — use Save')
      } else {
        setSaveError(message)
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  handleSaveRef.current = handleSave

  useEffect(() => {
    if (!dirty || loadingArticle || saving || !title.trim()) return
    const timer = window.setTimeout(() => {
      const nextStatus =
        status === 'ready_for_review'
          ? 'ready_for_review'
          : status === 'published' || status === 'scheduled'
            ? status
            : 'draft'
      void handleSaveRef.current(nextStatus, { auto: true })
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [
    dirty,
    loadingArticle,
    saving,
    title,
    slug,
    excerpt,
    contentHtml,
    category,
    contentType,
    tags,
    author,
    authorId,
    editorName,
    featuredImage,
    featured,
    scheduledAt,
    focusKeyphrase,
    metaTitle,
    metaDescription,
    seoNoIndex,
    status,
  ])

  const handleRestore = (version: { content: string; title: string; excerpt: string }) => {
    setTitle(version.title)
    setExcerpt(version.excerpt)
    editor?.commands.setContent(version.content)
    setContentHtml(version.content)
    setShowHistory(false)
  }

  const handlePreview = () => {
    if (slug) {
      window.open(`${window.location.origin}${articlePath({ category, slug: slug || slugify(title) })}?preview=true`, '_blank')
    }
  }

  if (loadingArticle) {
    return <div className="text-gray-400 text-center py-16">Loading article...</div>
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/admin')}
            className="p-2 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">
            {isEditing ? 'Edit Article' : 'New Article'}
          </h1>
          <span className="text-xs text-gray-400 hidden sm:inline">
            {saving && dirty ? 'Saving…' : autoSaveNote ? autoSaveNote : dirty ? 'Unsaved changes' : isEditing ? 'All changes saved' : 'Autosaves after you add a title'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2" data-tour="editor-actions">
          {isEditing && (
            <button
              onClick={handlePreview}
              className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span className="hidden sm:inline">Preview</span>
            </button>
          )}
          {isEditing && (
            <button
              onClick={() => { setShowHistory(!showHistory); if (!showHistory) fetchVersions() }}
              className={`flex items-center gap-1.5 px-3 py-2 border rounded-lg text-sm font-medium transition-colors ${
                showHistory ? 'border-primary text-primary bg-primary/5' : 'border-gray-300 text-gray-700 hover:bg-gray-50'
              }`}
            >
              <History className="w-4 h-4" />
              <span className="hidden sm:inline">History</span>
            </button>
          )}
          <button
            onClick={() =>
              handleSave(
                status === 'ready_for_review'
                  ? 'ready_for_review'
                  : 'draft',
              )
            }
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {!canPublish && (status === 'published' || status === 'scheduled') ? (
              'Save'
            ) : status === 'ready_for_review' ? (
              'Save'
            ) : (
              <>
                <span className="hidden sm:inline">Save</span> Draft
              </>
            )}
          </button>
          {status !== 'published' && status !== 'scheduled' && (
            <button
              onClick={() => handleSave('ready_for_review')}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-2 bg-sky-600 text-white rounded-lg text-sm font-medium hover:bg-sky-700 transition-colors disabled:opacity-50"
            >
              <ClipboardCheck className="w-4 h-4" />
              {status === 'ready_for_review' ? 'Update for review' : 'Ready for review'}
            </button>
          )}
          {canPublish && status === 'ready_for_review' && (
            <button
              onClick={() => handleSave('draft')}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-2 border border-sky-300 text-sky-700 rounded-lg text-sm font-medium hover:bg-sky-50 transition-colors disabled:opacity-50"
              title="Send back to the author as a draft"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">Return to draft</span>
            </button>
          )}
          {canPublish && (
            <button
              onClick={() => handleSave('published')}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark transition-colors disabled:opacity-50"
            >
              <Eye className="w-4 h-4" />
              Publish
            </button>
          )}
        </div>
      </div>

      {status === 'ready_for_review' && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-sky-50 border border-sky-200 text-sm text-sky-800 flex items-start gap-2">
          <ClipboardCheck className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            {canPublish
              ? 'This article is ready for review. Use Save to keep changes without leaving review, then publish, schedule, or return it to draft.'
              : 'Submitted for editor review. Use Save to keep changes while it stays in review.'}
          </span>
        </div>
      )}

      {reviewedBy && status !== 'ready_for_review' && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          Reviewed by <span className="font-semibold">{reviewedBy}</span>
          {reviewedAt
            ? ` · ${formatDistanceToNow(new Date(reviewedAt), { addSuffix: true })}`
            : ''}
        </div>
      )}

      {saveError && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {saveError}
        </div>
      )}

      {saveSuccess && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {saveSuccess}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Main editor area */}
        <div className={`${showHistory ? 'lg:col-span-1' : 'lg:col-span-2'} space-y-5`}>
          {/* Title */}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            data-tour="editor-title"
            placeholder="Article title"
            className="w-full text-2xl sm:text-3xl font-bold text-gray-900 placeholder:text-gray-300 focus:outline-none bg-transparent"
          />

          {/* Slug */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-400">Slug:</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(slugifyDraft(e.target.value))}
              onBlur={(e) => setSlug(slugify(e.target.value))}
              className="flex-1 px-2 py-1 text-gray-600 bg-gray-50 border border-gray-200 rounded text-sm focus:outline-none focus:border-primary"
            />
          </div>

          {/* Excerpt */}
          <textarea
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            placeholder="Write a short excerpt..."
            rows={2}
            className="w-full px-4 py-3 border border-gray-200 rounded-lg text-gray-700 placeholder:text-gray-300 focus:outline-none focus:border-primary resize-none text-sm"
          />

          {/* Editor toolbar */}
          {editor && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden" data-tour="editor-body">
              <div className="flex flex-wrap items-center gap-0.5 px-3 py-2 border-b border-gray-100 bg-gray-50">
                <ToolbarBtn
                  icon={<Bold className="w-4 h-4" />}
                  active={editor.isActive('bold')}
                  onClick={() => editor.chain().focus().toggleBold().run()}
                />
                <ToolbarBtn
                  icon={<Italic className="w-4 h-4" />}
                  active={editor.isActive('italic')}
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                />
                <div className="w-px h-5 bg-gray-200 mx-1" />
                <ToolbarBtn
                  icon={<Heading1 className="w-4 h-4" />}
                  active={editor.isActive('heading', { level: 1 })}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
                />
                <ToolbarBtn
                  icon={<Heading2 className="w-4 h-4" />}
                  active={editor.isActive('heading', { level: 2 })}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                />
                <div className="w-px h-5 bg-gray-200 mx-1" />
                <ToolbarBtn
                  icon={<List className="w-4 h-4" />}
                  active={editor.isActive('bulletList')}
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                />
                <ToolbarBtn
                  icon={<ListOrdered className="w-4 h-4" />}
                  active={editor.isActive('orderedList')}
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                />
                <ToolbarBtn
                  icon={<Quote className="w-4 h-4" />}
                  active={editor.isActive('blockquote')}
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                />
                <div className="w-px h-5 bg-gray-200 mx-1" />
                <ToolbarBtn
                  icon={<Link2 className="w-4 h-4" />}
                  active={editor.isActive('link')}
                  onClick={() => {
                    const url = prompt('Enter URL:')
                    if (url) editor.chain().focus().setLink({ href: url }).run()
                  }}
                />
                <label
                  className="p-1.5 rounded transition-colors cursor-pointer text-gray-500 hover:bg-gray-100 hover:text-gray-700"
                  title="Upload image, GIF, or video"
                >
                  <Image className="w-4 h-4" />
                  <input
                    type="file"
                    accept={MEDIA_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) handleImageUpload(f, 'content')
                      e.target.value = ''
                    }}
                  />
                </label>
                <ToolbarBtn
                  icon={<FolderOpen className="w-4 h-4" />}
                  active={false}
                  title="Choose from library"
                  onClick={() => setMediaPickerFor('content')}
                />
                <div className="w-px h-5 bg-gray-200 mx-1" />
                <ToolbarBtn
                  icon={<Undo className="w-4 h-4" />}
                  active={false}
                  onClick={() => editor.chain().focus().undo().run()}
                />
                <ToolbarBtn
                  icon={<Redo className="w-4 h-4" />}
                  active={false}
                  onClick={() => editor.chain().focus().redo().run()}
                />
                {uploading && <span className="ml-2 text-xs text-gray-400">Uploading image...</span>}
              </div>
              <EditorContent editor={editor} className="prose max-w-none" />
            </div>
          )}

          {/* SEO Panel */}
          <div data-tour="editor-seo-panel">
          <SEOPanel
            title={title}
            slug={slug}
            excerpt={excerpt}
            content={contentHtml}
            featuredImage={featuredImage}
            focusKeyphrase={focusKeyphrase}
            onFocusKeyphraseChange={setFocusKeyphrase}
            metaTitle={metaTitle}
            onMetaTitleChange={setMetaTitle}
            metaDescription={metaDescription}
            onMetaDescriptionChange={setMetaDescription}
          />
          </div>
        </div>

        {/* History panel */}
        {showHistory && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-900 text-sm mb-3 flex items-center gap-2">
                <History className="w-4 h-4 text-primary" />
                Version History
              </h3>
              {versions.length === 0 ? (
                <p className="text-xs text-gray-400">No versions saved yet. Versions are created each time you save.</p>
              ) : (
                <div className="space-y-2 max-h-[70vh] overflow-y-auto">
                  {versions.map((v, i) => (
                    <div
                      key={v.editedAt}
                      className="p-3 border border-gray-100 rounded-lg hover:border-primary/30 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium text-gray-700 truncate max-w-[60%]">
                          {v.title}
                        </span>
                        {i > 0 && (
                          <button
                            onClick={() => handleRestore(v)}
                            className="flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-gray-400">
                        {v.editedBy} &middot;{' '}
                        {v.editedAt && !isNaN(v.editedAt)
                          ? formatDistanceToNow(new Date(v.editedAt), { addSuffix: true })
                          : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sidebar */}
        <div className="space-y-5">
          {/* Featured Image */}
          <div className="bg-white rounded-xl border border-gray-200 p-5" data-tour="editor-featured-image">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Featured Image</h3>
            {featuredImage ? (
              <div className="relative group">
                <img src={featuredImage} alt="" className="w-full h-40 object-cover rounded-lg" />
                <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => setShowImageTools(true)}
                    className="p-1.5 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors"
                    title="Edit image"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setFeaturedImage('')}
                    className="p-1.5 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors text-xs"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center w-full h-40 border-2 border-dashed border-gray-200 rounded-lg cursor-pointer hover:border-primary transition-colors">
                <Upload className="w-8 h-8 text-gray-300 mb-2" />
                <span className="text-xs text-gray-400">Upload image</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) handleImageUpload(f, 'featured')
                  }}
                />
              </label>
            )}
            <button
              type="button"
              onClick={() => setMediaPickerFor('featured')}
              className="w-full mt-3 inline-flex items-center justify-center gap-2 px-3 py-2 border border-gray-200 rounded-lg text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Choose from library
            </button>
            <input
              type="text"
              value={featuredImage}
              onChange={(e) => setFeaturedImage(e.target.value)}
              placeholder="Or paste image URL"
              className="w-full mt-3 px-3 py-2 border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-primary"
            />
          </div>

          {/* Category */}
          <div className="bg-white rounded-xl border border-gray-200 p-5" data-tour="editor-category">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Category</h3>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:border-primary"
            >
              {Object.entries(CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>{label}</option>
              ))}
            </select>
          </div>

          {/* Content Type */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Content Type</h3>
            <div className="flex gap-1 bg-gray-50 p-1 rounded-lg">
              {(Object.entries(CONTENT_TYPE_LABELS) as [ContentType, string][]).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setContentType(val)}
                  className={`flex-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    contentType === val
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Scheduling — editors & admins only */}
          {canPublish ? (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-900 text-sm mb-3 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-primary" />
                Schedule
              </h3>
              <input
                type="datetime-local"
                step={1}
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:border-primary"
              />
              {scheduledAt && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    onClick={() => handleSave('scheduled')}
                    disabled={saving}
                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-amber-500 text-white rounded-lg text-xs font-semibold hover:bg-amber-600 transition-colors disabled:opacity-50"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Schedule
                  </button>
                  <button
                    onClick={() => setScheduledAt('')}
                    className="px-3 py-2 text-xs text-gray-500 hover:text-gray-700"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-900 text-sm mb-2 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-primary" />
                Publishing
              </h3>
              <p className="text-xs text-gray-500 leading-relaxed">
                Save your draft, then submit it for review when ready. Editors and admins handle publishing and scheduling.
              </p>
            </div>
          )}

          {/* Author */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Author</h3>
            <select
              value={authorId}
              onChange={(e) => {
                const sel = authors.find((a) => a.id === e.target.value)
                setAuthorId(e.target.value)
                if (sel) setAuthor(sel.name)
              }}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:border-primary"
            >
              <option value="">Select an author...</option>
              {authors.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            {!authorId && (
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Or type a name"
                className="w-full mt-2 px-3 py-2 border border-gray-200 rounded-lg text-xs text-gray-500 focus:outline-none focus:border-primary"
              />
            )}
          </div>

          {/* Editor */}
          <div className="bg-white rounded-xl border border-gray-200 p-5" data-tour="editor-edited-by">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Edited by</h3>
            <select
              value={editorId}
              onChange={(e) => {
                const sel = authors.find((a) => a.id === e.target.value)
                setEditorId(e.target.value)
                if (sel) setEditorName(sel.name)
                else if (!e.target.value) setEditorName('')
              }}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:border-primary"
            >
              <option value="">None / same as author</option>
              {authors.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <p className="text-xs text-gray-400 mt-1">
              Public byline credit under Written by. Auto-filled when an editor/admin completes a review
              if left blank.
            </p>
            {reviewedBy ? (
              <p className="text-xs text-emerald-700 mt-2">
                Admin credit: reviewed by {reviewedBy}
                {reviewedAt
                  ? ` (${formatDistanceToNow(new Date(reviewedAt), { addSuffix: true })})`
                  : ''}
              </p>
            ) : null}
          </div>

          {/* Tags */}
          <div className="bg-white rounded-xl border border-gray-200 p-5" data-tour="editor-tags">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Tags</h3>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="tag1, tag2, tag3"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:border-primary"
            />
            <p className="text-xs text-gray-400 mt-1">Separate with commas</p>
          </div>

          {/* Options */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-gray-900 text-sm mb-3">Options</h3>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary"
              />
              <span className="text-sm text-gray-700">Featured article</span>
            </label>
          </div>
        </div>
      </div>

      {/* Image Tools Modal */}
      {showImageTools && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900">Edit Featured Image</h2>
              <button
                onClick={() => setShowImageTools(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 transition-colors"
              >
                ✕
              </button>
            </div>
            <ImageTools
              initialSrc={featuredImage}
              onApply={(dataUrl) => {
                setFeaturedImage(dataUrl)
                void createAsset({
                  url: dataUrl,
                  name: title.trim() || 'Featured image',
                  alt: title.trim(),
                  tags: ['featured'],
                  createdBy: uid || '',
                })
                setShowImageTools(false)
              }}
              compact
            />
          </div>
        </div>
      )}

      <MediaPicker
        open={mediaPickerFor !== null}
        onClose={() => setMediaPickerFor(null)}
        title={mediaPickerFor === 'featured' ? 'Choose featured image' : 'Insert image or video'}
        imagesOnly={mediaPickerFor === 'featured'}
        onSelect={(asset) => {
          if (mediaPickerFor === 'featured') {
            if (isVideoUrl(asset.url)) {
              setSaveError('Featured media must be an image or GIF, not a video.')
              return
            }
            setFeaturedImage(asset.url)
          } else if (editor) {
            if (isVideoUrl(asset.url)) {
              editor.chain().focus().setVideo({ src: asset.url }).run()
            } else {
              editor.chain().focus().setImage({ src: asset.url, alt: asset.alt || asset.name }).run()
            }
          }
        }}
      />
    </div>
  )
}

function ToolbarBtn({
  icon,
  active,
  onClick,
  title,
}: {
  icon: React.ReactNode
  active: boolean
  onClick: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`p-1.5 rounded transition-colors ${
        active ? 'bg-primary/10 text-primary' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
      }`}
    >
      {icon}
    </button>
  )
}
