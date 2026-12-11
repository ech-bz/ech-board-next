import { contentUrl } from './content'
import type { RelayEndpoint } from './url'

export function reactionUrl(relay: RelayEndpoint | undefined, hex: string, boardId: string): string {
  return relay ? contentUrl(relay, [boardId], hex) : ''
}
