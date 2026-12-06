import type { Post } from '../entities/post'

export function postContribution(post: Post) {
  return {
    ready: post.locallyVisible,
    counted: !post.deleted,
    visible: post.locallyVisible && !post.deleted,
    media: post.locallyHidden ? [] : post.media.filter((item) => !item.banned && !item.missing).map(({ hash }) => ({ postId: post.id, hash })),
  }
}
