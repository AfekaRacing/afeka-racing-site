import { useState } from 'react'
import { orna25Page as t } from '../data/orna25'
import type { Values } from './model.js'

/** הורדת החישוב לאקסל. הספרייה כבדה, ולכן נטענת רק בלחיצה. */
export function ExcelButton({ values, name = '', disabled }: { values: Values; name?: string; disabled?: boolean }) {
  const c = t.calc
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const run = async () => {
    setState('busy')
    try {
      const { downloadExcel } = await import('./excel')
      setState((await downloadExcel(values, name)) ? 'idle' : 'failed')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <button type="button" className="btn btn--outline" onClick={run} disabled={disabled || state === 'busy'}>
        {state === 'busy' ? c.excelBusy : c.excel}
      </button>
      {state === 'failed' && <p role="alert">{c.excelFailed}</p>}
    </>
  )
}
