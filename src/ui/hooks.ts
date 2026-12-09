import { useEffect, useState } from 'react'
import { useGame } from '../core/store'

/** Aktuelle (ggf. per Zeitmaschine verschobene) Zeit, minütlich aktualisiert. */
export function useNow() {
  const nowFn = useGame(g => g.now)
  const offset = useGame(g => g.s.settings.clockOffsetMs)
  const [, tick] = useState(0)
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 30_000); return () => clearInterval(i) }, [])
  void offset
  return nowFn()
}
