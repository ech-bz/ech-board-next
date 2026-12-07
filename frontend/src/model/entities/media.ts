export type MediaKind =
  | { type: 'image'; width: number; height: number }
  | { type: 'video'; width: number; height: number; durationMs: number | null }
  | { type: 'audio'; durationMs: number | null; title: string | null; artist: string | null }
  | { type: 'pdf' }

export interface Media {
  mime: string
  size: number
  kind: MediaKind
}

export interface MediaInfo {
  thumbUrl: string | undefined
  fullUrl: string
  meta: Media | null
  postId: string
  threadId: string
  hash: string
  banned: boolean
  art: boolean
}

export interface MediaReference {
  postId: string
  hash: string
}
