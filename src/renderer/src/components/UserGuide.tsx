import { t, useLanguage } from '../lib/language'
import { useEffect, useRef, type JSX } from 'react'
import { IconClose, IconFileText } from './icons'
import { guide } from './userGuideContent'

export function UserGuide({ onClose }: { onClose: () => void }): JSX.Element {
  const language = useLanguage()
  const chapters = guide[language]
  const documentRef = useRef<HTMLElement>(null)
  const contents = useRef<HTMLElement>(null)
  const chapterHeadings = useRef<Array<HTMLHeadingElement | null>>([])
  useEffect(() => { documentRef.current?.focus({ preventScroll: true }) }, [])

  const jump = (target: HTMLElement | null | undefined): void => {
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }

  return (
    <section className="pane guide-pane" aria-label={t('教程文档')} onKeyDown={(event) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }}>
      <header className="pane-head is-active">
        <span className="format-mark mono" aria-hidden="true"><IconFileText width={13} height={13} /></span>
        <span className="pane-name">{t('教程文档')}</span>
        <span className="guide-readonly">{t('只读')}</span>
        <button type="button" className="pane-icon-btn" title={t('关闭教程')} aria-label={t('关闭教程')} onClick={onClose}>
          <IconClose />
        </button>
      </header>
      <div className="pane-body has-page-wallpaper">
        <div className="page-wallpaper" aria-hidden="true" />
        <article ref={documentRef} className="guide-document" tabIndex={0} aria-label={t('教程文档')}>
          <div className="guide-cover">
            <h1>{t('教程文档')}</h1>
          </div>
          <div className="guide-text">
            <p className="guide-intro">{t('第一次使用 PageMesh？从创建一本笔记本开始，或在目录中查找你现在要完成的任务。')}</p>
            <nav ref={contents} tabIndex={-1} className="guide-contents" aria-label={t('教程目录')}>
              <h2>{t('教程目录')}</h2>
              <ol>
                {chapters.map(({ title }, index) => (
                  <li key={index}><button type="button" onClick={() => jump(chapterHeadings.current[index])}>{title}</button></li>
                ))}
              </ol>
            </nav>
            <div className="guide-chapters">
              {chapters.map(({ title, intro, steps, tip }, index) => (
                <section className="guide-chapter" key={index}>
                  <h2 ref={(element) => { chapterHeadings.current[index] = element }} tabIndex={-1}>{title}</h2>
                  <p>{intro}</p>
                  <ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
                  {tip ? <p className="guide-tip">{tip}</p> : null}
                  <button type="button" className="text-btn guide-back" onClick={() => jump(contents.current)}>
                    {t('返回目录')}
                  </button>
                </section>
              ))}
            </div>
          </div>
        </article>
      </div>
    </section>
  )
}
