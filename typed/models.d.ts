export type Cursor = string | number
export interface Page<T> {
  rows: T[]
  next?: Cursor | null
}
export interface Collection {
  id: number
  name: string
  createdAt?: string | null
}
export interface Bookmark {
  id: number
  collectionId: number
  name: string
  url: string
  description?: string
  tags?: readonly string[]
}
export interface BrowserTab {
  incognito?: boolean
  windowId?: number
  url?: string
  title?: string
  favIconUrl?: string
}
export interface SavedTab {
  url: string
  name: string
  favIconUrl?: string
  pinned?: boolean
}
export interface Credentials {
  username: string
  password: string
  code?: string
}
