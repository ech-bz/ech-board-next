import { describeError } from '../../model/errors'
import type { Post } from '../../model/entities/post'
import { forumKey } from '../../model/selectors/forum'
import { resourceKey } from '../../model/state/resources'
import { type Commit } from '../commit'
import { postChanges } from '../ingestion/pages'
import { Calls } from '../io/ech/forumApi'
import { EntityId } from '../io/ech/protocol/entityId'

import type { ForumState } from '../../model/state/forum'
import type { VoteStatus } from '../../model/state/operations'
import type { ForumGateway } from '../forumGateway'
import type { Receive } from '../ingestion/receive'

export function createPostCommands(model: ForumState, commit: Commit, gateway: ForumGateway, receive: Receive) {
  const { readPost, connect } = gateway
  return {
    async resolvePost(relayUrl: string, board: string, number: number) {
      const id = EntityId.post(board, number)
      const revision = model.page.revision
      const data = await readPost(relayUrl, id)
      if (model.page.revision !== revision) throw new Error('Page changed')
      const changes = postChanges(data)
      receive({ ...changes, retention: 'resolved' })
      const scope = model.scopes[forumKey(data.forumId)]
      return { post: scope.entities.posts[id], board: scope.entities.boards[EntityId.board(data.board.key.slug)], thread: scope.entities.threads[data.threadId] }
    },
    addContent(hash: string, bytes: Uint8Array, root = model.page.forumId) {
      const scope = root ? model.scopes[forumKey(root)] : null
      if (scope) receive({ scope: { forumId: scope.root, relayUrl: scope.relayUrl }, contents: [[hash, bytes]] })
    },
    async vote(postId: string, forumId: string, choices: string[]) {
      const root = forumKey(forumId)
      const scope = model.scopes[root]
      const post = scope?.entities.posts[postId]
      if (!post?.poll || post.hidden || post.locallyHidden || post.voteStatus || !choices.length) return
      const key = resourceKey(root, postId)
      const setStatus = (status: VoteStatus | null, confirmed: readonly string[] = []) => commit({
        type: 'vote.setStatus', value: { key, status: status ? { status, choices: confirmed } : null },
      })
      setStatus('pending')
      try {
        const api = await connect(scope.relayUrl)
        if (model.scopes[root] !== scope || !scope.entities.posts[postId]) {
          setStatus(null)
          return
        }
        await api.append(Calls.post.vote(postId, choices))
        setStatus('voted', choices)
      } catch (error) {
        const detail = describeError(error)
        if (typeof detail !== 'string' && detail.code === 'AlreadyVoted') {
          setStatus('voted')
          return
        }
        setStatus(null)
        throw error
      }
    },
    async reactToPost(record: Post, context: { forumId: string; relayUrl: string }, reaction: string) {
      const id = record.id
      const key = resourceKey(context.forumId, id)
      if (model.operations.reacting[key] || record.reactionPending) return
      commit({ type: 'reaction.setBusy', value: { key, busy: true } })
      const current = record.myReaction
      const root = forumKey(context.forumId)
      const scope = model.scopes[root]
      try {
        const api = await connect(context.relayUrl)
        if (model.scopes[root] !== scope) return
        await api.append(Calls.post.react(id, current, reaction), [], undefined, (txid) => {
          commit({ type: 'reaction.setPending', value: { root, id, value: { txid, local: current === reaction ? null : reaction, base: record.myReactionBase } } })
        })
      } catch (error) {
        if (model.scopes[root] === scope) commit({ type: 'reaction.setPending', value: { root, id, value: null } })
        throw error
      } finally {
        commit({ type: 'reaction.setBusy', value: { key, busy: false } })
      }
    }
  }
}
