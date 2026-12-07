export type VoteStatus = 'pending' | 'voted'

export interface VoteOperation {
  status: VoteStatus
  choices: readonly string[]
}

export interface OperationsState {
  posting: boolean
  uploadProgress: number | null
  moderating: boolean
  reacting: Record<string, boolean>
  votes: Partial<Record<string, VoteOperation>>
  selectionProgress: { done: number; total: number } | null
}

