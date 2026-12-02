'use client'

import { useSyncExternalStore } from 'react'

const subscribe = () => () => undefined
const browserWorkspace = () => typeof window !== 'undefined' &&
  ['roomchang.serviettelab.com', 'roomchang.localhost'].includes(window.location.hostname)

/** The server/client hydration snapshot agrees before host-specific controls mount. */
export const useRoomchangWorkspace = () => useSyncExternalStore(subscribe, browserWorkspace, () => false)
