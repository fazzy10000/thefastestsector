import { wordpressDisplayUrl } from '../lib/wordpressImage'

/** Featured photo with a reserved 16:9 box so the layout does not jump when it loads. */
export default function StoryImage({
  src,
  alt,
  priority = false,
  className = '',
}: {
  src: string
  alt: string
  priority?: boolean
  className?: string
}) {
  return (
    <img
      src={wordpressDisplayUrl(src)}
      alt={alt}
      width={1280}
      height={720}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'low'}
      className={className}
    />
  )
}
