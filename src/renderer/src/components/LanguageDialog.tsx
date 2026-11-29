import type { JSX } from 'react'
import { setLanguage, t, useLanguage } from '../lib/language'
import { HelpDialog } from './HelpDialog'
import { IconClose } from './icons'

export function LanguageDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const current = useLanguage()
  return <HelpDialog className="language-dialog" label={t('选择界面语言')} onClose={onClose}>
    <header>
      <h2>{t('语言')}</h2>
      <button type="button" className="icon-btn" aria-label={t('关闭')} onClick={onClose}><IconClose /></button>
    </header>
    <fieldset className="language-options" aria-label={t('选择界面语言')}>
      <label><input type="radio" name="language" checked={current === 'en'} data-initial-focus={current === 'en' || undefined} onChange={() => setLanguage('en')} />
        <span lang="en">English</span><small>EN</small></label>
      <label><input type="radio" name="language" checked={current === 'zh-CN'} data-initial-focus={current === 'zh-CN' || undefined} onChange={() => setLanguage('zh-CN')} />
        <span lang="zh-CN">简体中文</span><small>ZH</small></label>
    </fieldset>
    <footer><button type="button" className="btn btn-primary" onClick={onClose}>{t('完成')}</button></footer>
  </HelpDialog>
}
