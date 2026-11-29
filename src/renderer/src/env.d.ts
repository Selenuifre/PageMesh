/// <reference types="vite/client" />

import type { PageMeshApi } from '@shared/api'

declare global {
  interface Window {
    pagemesh: PageMeshApi
  }
}

export {}
