const VISITOR_KEY = 'tfs_visitor_id'

/** Anonymous per-browser ID used to de-duplicate likes, comments and shares. */
export function getVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  } catch {
    return ''
  }
}
