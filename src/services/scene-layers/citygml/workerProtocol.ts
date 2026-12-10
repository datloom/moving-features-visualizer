import type { CityGmlParseResult } from './parseCityGml'
import type { CityGmlProgress } from './processCityGml'

export type CityGmlWorkerResponse =
  | ({ readonly type: 'progress' } & CityGmlProgress)
  | { readonly type: 'result'; readonly result: CityGmlParseResult }
  | { readonly type: 'error'; readonly message: string }
