import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatCell, isNumeric } from '../lib/sheets'
import type { XCell, XSheet } from '../lib/xlsx'

function Cell({ cell, bold, first }: { cell: XCell; bold?: boolean; first?: boolean }) {
  return (
    <td className={cn('px-3 py-1.5', (isNumeric(cell) || first) && 'whitespace-nowrap', isNumeric(cell) && 'text-right tabular-nums', bold && 'font-semibold')}>
      {formatCell(cell) || (cell.t === 'str' || cell.t === 'blank' ? '' : '—')}
    </td>
  )
}

/** True while the browser makes the pages to print (the button, Ctrl+P, "save as PDF"). */
function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    // flushSync: the browser takes its picture right after this event, so the rows must be there before it ends
    const start = () => flushSync(() => setPrinting(true))
    const end = () => setPrinting(false)
    window.addEventListener('beforeprint', start)
    window.addEventListener('afterprint', end)
    return () => {
      window.removeEventListener('beforeprint', start)
      window.removeEventListener('afterprint', end)
    }
  }, [])
  return printing
}

/**
 * A report drawn as a table: the same cells that go into the Excel file. Prints cleanly (borders, small type).
 * `step`: a long report shows this many rows on the screen first, and more on request. The total, the Excel file and the paper always have all of them.
 */
export function ReportTable({ sheet, caption, emptyText, step }: { sheet: XSheet; caption: string; emptyText: string; step?: number }) {
  const printing = usePrinting()
  const [steps, setSteps] = useState(1)
  const visible = step === undefined || printing ? sheet.rows : sheet.rows.slice(0, steps * step)
  if (sheet.rows.length === 0) {
    return (
      <p role="status" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        {emptyText}
      </p>
    )
  }
  return (
    <div className="space-y-3">
      <div className="relative overflow-x-auto rounded-lg border print:overflow-visible print:rounded-none print:border-0">
        <table className="w-full text-sm print:text-[11px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-muted/50 text-left">
            <tr>
              {sheet.head.map((text, i) => {
                const sample = sheet.rows[0]?.[i]
                return (
                  <th key={text} scope="col" className={cn('px-3 py-1.5 font-medium', isNumeric(sample) && 'text-right')}>
                    {text}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((row, r) => (
              <tr key={r} className="print:break-inside-avoid">
                {row.map((cell, c) => (
                  <Cell key={c} cell={cell} first={c === 0} />
                ))}
              </tr>
            ))}
          </tbody>
          {sheet.total && (
            <tfoot className="border-t-2 bg-muted/30">
              <tr>
                {sheet.total.map((cell, c) => (
                  <Cell key={c} cell={cell} bold first={c === 0} />
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {step !== undefined && visible.length < sheet.rows.length && (
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <p role="status" className="text-sm text-muted-foreground">
            Ekranda ilk {visible.length} satır var (toplam {sheet.rows.length}). Excel dosyası ve yazdırma bütün satırları içerir.
          </p>
          <Button variant="outline" size="sm" onClick={() => setSteps(steps + 1)}>
            Daha fazla göster
          </Button>
        </div>
      )}
    </div>
  )
}
