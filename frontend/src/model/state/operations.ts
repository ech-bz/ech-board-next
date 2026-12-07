export type VoteStatus = 'pending' | 'voted'

export interface OperationsState {
  posting: boolean
  uploadProgress: number | null
  moderating: boolean
  reacting: Record<string, boolean>
  votes: Partial<Record<string, VoteStatus>>
  selectionProgress: { done: number; total: number } | null
}

