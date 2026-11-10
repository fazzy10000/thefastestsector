import { Link } from 'react-router-dom'
import { formatDistanceToNow } from 'date-fns'
import type { Article } from '../lib/types'
import { CATEGORY_LABELS, CATEGORY_COLORS } from '../lib/types'
import { articlePath } from '../lib/articlePath'
import { displayAuthorName } from '../lib/formatAuthor'
import StoryImage from './StoryImage'

interface ArticleCardProps {
  article: Article
  variant?: 'default' | 'hero' | 'compact'
}

function safeTimeAgo(ts: number | null | undefined): string {
  if (!ts || isNaN(ts)) return ''
  try {
    return formatDistanceToNow(new Date(ts), { addSuffix: true })
  } catch {
    return ''
  }
}

function CategoryBadge({
  category,
  size = 'sm',
}: {
  category: Article['category']
  size?: 'sm' | 'md'
}) {
  return (
    <span
      className={`${CATEGORY_COLORS[category]} text-white font-bold uppercase tracking-wider rounded ${
        size === 'md' ? 'text-[11px] px-2.5 py-1' : 'text-[10px] px-2 py-0.5'
      }`}
    >
      {CATEGORY_LABELS[category]}
    </span>
  )
}

function MetaRow({
  author,
  timeAgo,
  light = false,
}: {
  author: string
  timeAgo: string
  light?: boolean
}) {
  if (!author && !timeAgo) return null
  return (
    <div
      className={`flex items-center gap-2 text-[11px] ${
        light ? 'text-white/65' : 'text-text-secondary dark:text-white/45'
      }`}
    >
      {author ? <span className="font-medium truncate">{author}</span> : null}
      {author && timeAgo ? <span className={light ? 'text-white/35' : 'opacity-40'}>·</span> : null}
      {timeAgo ? <span className="shrink-0">{timeAgo}</span> : null}
    </div>
  )
}

export default function ArticleCard({ article, variant = 'default' }: ArticleCardProps) {
  const timeAgo = safeTimeAgo(article.publishedAt ?? article.createdAt)
  const href = articlePath(article)
  const authorLabel = displayAuthorName(article.author)
  const imageSrc = article.featuredImage || '/placeholder.jpg'

  if (variant === 'hero') {
    return (
      <Link to={href} className="group block relative overflow-hidden rounded-2xl">
        <div className="aspect-[16/10] md:aspect-[21/9]">
          <StoryImage
            src={imageSrc}
            alt={article.title}
            priority
            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
          />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-black/10" />
        <div className="absolute inset-x-0 bottom-0 p-5 md:p-8">
          <div className="mb-3">
            <CategoryBadge category={article.category} size="md" />
          </div>
          <h2 className="text-white text-2xl md:text-4xl font-black leading-[1.1] tracking-tight mb-3 max-w-3xl group-hover:text-primary transition-colors">
            {article.title}
          </h2>
          {article.excerpt ? (
            <p className="text-white/70 text-sm md:text-base line-clamp-2 mb-4 max-w-2xl hidden sm:block">
              {article.excerpt}
            </p>
          ) : null}
          <MetaRow author={authorLabel} timeAgo={timeAgo} light />
        </div>
      </Link>
    )
  }

  if (variant === 'compact') {
    return (
      <Link to={href} className="group flex flex-col h-full overflow-hidden rounded-xl border border-gray-200/80 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:border-primary/40 dark:hover:border-primary/40 transition-colors">
        <div className="relative aspect-[16/10] overflow-hidden bg-gray-100 dark:bg-white/5">
          <StoryImage
            src={imageSrc}
            alt={article.title}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-80" />
          <div className="absolute left-3 bottom-3">
            <CategoryBadge category={article.category} />
          </div>
        </div>
        <div className="flex flex-col flex-1 p-3.5">
          <h3 className="text-text-primary dark:text-white font-bold text-[15px] leading-snug tracking-tight line-clamp-2 group-hover:text-primary transition-colors mb-2">
            {article.title}
          </h3>
          <div className="mt-auto pt-2 border-t border-gray-100 dark:border-white/8">
            <MetaRow author={authorLabel} timeAgo={timeAgo} />
          </div>
        </div>
      </Link>
    )
  }

  return (
    <Link
      to={href}
      className="group flex flex-col h-full overflow-hidden rounded-2xl border border-gray-200/80 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:border-primary/40 dark:hover:border-primary/40 transition-colors"
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-gray-100 dark:bg-white/5">
        <StoryImage
          src={imageSrc}
          alt={article.title}
          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.05]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
        <div className="absolute left-4 bottom-4">
          <CategoryBadge category={article.category} size="md" />
        </div>
      </div>
      <div className="flex flex-col flex-1 p-5">
        <h3 className="text-text-primary dark:text-white font-black text-xl leading-tight tracking-tight mb-2 line-clamp-2 group-hover:text-primary transition-colors">
          {article.title}
        </h3>
        {article.excerpt ? (
          <p className="text-text-secondary dark:text-white/55 text-sm leading-relaxed line-clamp-2 mb-4">
            {article.excerpt}
          </p>
        ) : null}
        <div className="mt-auto pt-3 border-t border-gray-100 dark:border-white/8">
          <MetaRow author={authorLabel} timeAgo={timeAgo} />
        </div>
      </div>
    </Link>
  )
}
