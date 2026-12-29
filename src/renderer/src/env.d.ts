import type { MarolaApi } from '../../shared/types'

declare global {
  interface Window {
    marola: MarolaApi
  }
}
