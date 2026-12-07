import type { MediaReference } from '../../model/entities/media'
import { forumKey } from '../../model/selectors/forum'
import type { ForumQueries } from '../../model/selectors/queries'
import type { ForumState } from '../../model/state/forum'
import type { Commit } from '../commit'

export function createAudioCommands(model: ForumState, read: ForumQueries, commit: Commit) {
  const playAudio = (forumId: string, reference: MediaReference) => {
    const root = forumKey(forumId)
    const media = read.audioMedia(root, reference)
    if (!media) return false
    commit({ type: 'audio.set', value: { forumId: root, threadId: media.threadId, postId: reference.postId, hash: reference.hash, playing: true } })
    return true
  }

  return {
    playAudio,
    playAdjacentAudio(direction: -1 | 1) {
      const audio = model.audio
      if (!audio) return false
      const track = read.adjacentAudioTrack(direction)
      return !!track && playAudio(audio.forumId, track)
    },
    setAudioPlaying(playing: boolean) {
      if (model.audio && model.audio.playing !== playing) commit({ type: 'audio.patch', value: { playing } })
    },
    openAudioPlaylist() {
      const audio = model.audio
      if (audio) commit({ type: 'dialogs.patch', value: { audioPlaylist: { forumId: audio.forumId, threadId: audio.threadId } } })
    },
    closeAudio() {
      commit({ type: 'audio.set', value: null }, { type: 'dialogs.patch', value: { audioPlaylist: null } })
    },
  }
}
