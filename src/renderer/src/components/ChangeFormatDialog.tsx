import { t } from '../lib/language'
import { useState, type JSX } from 'react'
import { EDITABLE_FORMATS, EDITABLE_FORMAT_NAMES, type ChangeFormatInput, type EditableFormat } from '@shared/formats'
import type { PageDetail } from '@shared/types'
import { errorMessage } from '../lib/api'
import { IconClose } from './icons'

export function ChangeFormatDialog({ page, onChange, onClose }: {
  page: PageDetail
  onChange: (input: ChangeFormatInput) => Promise<'changed' | 'occupied'>
  onClose: () => void
}): JSX.Element {
  const [format, setFormat] = useState<EditableFormat | ''>('')
  const [occupied, setOccupied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const apply = async (mode: ChangeFormatInput['mode']): Promise<void> => {
    if (!format || busy) return
    setBusy(true)
    setError('')
    try {
      if (await onChange({ facetId: page.facetId, format, mode }) === 'occupied') setOccupied(true)
      else onClose()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <div className="link-scrim" onMouseDown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose()
  }}>
    <form className="format-change" role="dialog" aria-modal="true" aria-label={t("更改内容页格式")}
      onSubmit={(event) => { event.preventDefault(); if (!occupied) void apply('empty') }}
      onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose() } }}>
      <header>
        <strong>{t("更改内容页格式")}</strong>
        <button className="icon-btn" type="button" aria-label={t("关闭格式设置")} onClick={onClose} disabled={busy}>
          <IconClose />
        </button>
      </header>
      <select className="doc-btn" autoFocus aria-label={t("目标格式")} value={format} disabled={busy}
        onChange={(event) => {
          setFormat(event.target.value as EditableFormat | '')
          setOccupied(false)
          setError('')
        }}>
        <option value="">{t("选择目标格式")}</option>
        {EDITABLE_FORMATS.filter((item) => item !== page.format).map((item) =>
          <option key={item} value={item}>{t(EDITABLE_FORMAT_NAMES[item])}</option>)}
      </select>
      {occupied ? <p>{t("当前内容页已有内容。清空会移除正文及该内容页上的注释标记。")}</p> : null}
      <div className="dialog-actions">
        {occupied ? <>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void apply('clear')}>{t("清空并更改")}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void apply('append')}>{t("追加内容页")}</button>
        </> : <button className="btn btn-primary btn-sm" disabled={!format || busy}>{t("更改")}</button>}
      </div>
      {error ? <p className="link-error" role="alert">{error}</p> : null}
    </form>
  </div>
}
