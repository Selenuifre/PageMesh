import { useState, type JSX } from 'react'
import { t, useLanguage } from '../lib/language'
import {
  IconArrowUpRight, IconCapture, IconClose, IconFileText, IconGrid, IconLayers,
  IconLink, IconPlus, IconSparkle
} from './icons'
import { HelpDialog } from './HelpDialog'
import { PaperLight } from './PaperLight'

const steps = [
  {
    icon: IconLayers,
    en: {
      title: 'Start with a notebook',
      body: 'Each notebook is a .pagem file you can keep in a folder of your choice. It holds your pages, connections, and imported files.',
      actions: ['Select New Notebook, enter a name, and choose where to save the .pagem file.', 'Use Open Notebook or double-click a .pagem file in Windows to edit it. Each notebook opens in its own window and saves as you work.']
    },
    'zh-CN': {
      title: '从一本笔记本开始',
      body: '每本笔记本都是一份 .pagem 文件，集中保存页面、关系和导入的附件。你可以自行选择保存位置。',
      actions: ['选「新建笔记本」，输入名称，然后选择 .pagem 文件的保存位置。', '用「打开笔记本」或在 Windows 双击 .pagem 文件即可编辑。每本笔记使用独立窗口，编辑会自动保存。']
    }
  },
  {
    icon: IconPlus,
    en: {
      title: 'Create your first page',
      body: 'A Markdown page is a place to write and format notes. PageMesh saves your edits as you work.',
      actions: ['Select + at the top right. Double-click the page title to rename it.', 'Click in the page and type. Try starting a heading with # and a space, then writing a short list below.']
    },
    'zh-CN': {
      title: '创建第一张页面',
      body: 'Markdown 页用来记录和排版笔记。PageMesh 会在编辑时自动保存。',
      actions: ['点击右上角的 + 新建页面。双击页面标题可以重命名。', '点击正文后输入文字。试着用 # 加空格写一个标题，再在下面写一份清单。']
    }
  },
  {
    icon: IconGrid,
    en: {
      title: 'Make room for two pages',
      body: 'The workspace is divided into panes. A pane is a window within the workspace. It can display a page or wait for you to open one.',
      actions: ['Choose View → Pane Layout → Side by Side.', 'In an empty pane, choose Open and select a page. Drag a pane using its top-left handle or resize it from the bottom right.']
    },
    'zh-CN': {
      title: '让两张页面并排',
      body: '工作区可以分成多个窗格。窗格是工作区内的显示区域，可以打开一张页面，也可以先留空。',
      actions: ['选择「视图 → 窗格布局 → 左右」。', '在空窗格点「打开」并选择一张页面。拖动左上角手柄可移动窗格，拖动右下角可调整大小。']
    }
  },
  {
    icon: IconFileText,
    en: {
      title: 'Bring in your material',
      body: 'Imported local files are copied into the notebook, so they stay available when you move the .pagem file. A Link Page keeps the website address.',
      actions: ['Drag a PDF, document, image, or video into the workspace, or choose File → Import Files.', 'To save a website, select Open Page (the magnifying glass at the top right), then Link Page. Paste the full address. In Browser Mode, choose a browser and select Browse Here.']
    },
    'zh-CN': {
      title: '把资料带进工作区',
      body: '本地资料会复制到笔记本中，移动 .pagem 文件后仍能读取。链接页保存的是网页地址。',
      actions: ['把 PDF、文档、图片或视频拖入工作区，也可以选「文件 → 导入文件」。', '要保存网站，点击右上角的放大镜「打开页面」，再点「链接页」并粘贴完整网址。在浏览器模式中选择浏览器，再点「在此浏览」。']
    }
  },
  {
    icon: IconLink,
    en: {
      title: 'Connect your pages',
      body: 'Use a reference to show which page supports a note. The referenced page lists the notes that use it under Reasoning.',
      actions: ['On your note, select the chain icon (References), choose Choose References, then tick the source page.', 'Choose View → Open Connections to see the notebook as a graph. Select a node to open its page.']
    },
    'zh-CN': {
      title: '用关系连接页面',
      body: '「引用」说明一篇笔记用了哪一张页面作为依据。被引用的页面会在「推理」里列出用到它的笔记。',
      actions: ['在笔记标题栏点链条图标「引用」，进入「引用自界面」，再勾选资料页。', '打开「视图 → 打开脉络」查看笔记本的关系图。点击节点可打开对应的页面。']
    }
  },
  {
    icon: IconLayers,
    en: {
      title: 'Group related work',
      body: 'A composite page keeps several content pages under a single title. For example, keep your notes and a mind map together.',
      actions: ['On the page whose title you want to keep, open Content Pages → Merge Pages and select the other page.', 'After merging, use the arrows around the page number to switch content pages. Use View → Page List to find any page in the notebook.']
    },
    'zh-CN': {
      title: '把相关内容整理在一起',
      body: '组合页用一个标题归纳多张内容页，例如把一份学习笔记及其思维导图放在一起。',
      actions: ['在要保留标题的页面打开「内容页 → 合并页面」，选择另一页并确认。', '合并后，可用页码两侧的箭头切换内容页。也可以从「视图 → 页面列表」查找笔记本中的页面。']
    }
  },
  {
    icon: IconCapture,
    en: {
      title: 'Start from the source',
      body: 'An annotation has its own page and stays linked to the original passage, image, or screenshot.',
      actions: ['Select a passage and right-click. Use Excerpt for a linked note or Mark for an in-place highlight. For a webpage image, use Screenshot for AI Annotation.', 'Continue to preview the exact image, pick a model that accepts images, and add a prompt if you like. The Source button on the result returns you to the webpage.']
    },
    'zh-CN': {
      title: '从原文出发',
      body: '注释会独立成页，同时保留原段落、图片或截图的出处。',
      actions: ['选中文字后右键。「摘录」会创建一张能返回原文的注释页，「标记」会在原处高亮。网页上的图表可以用「截图并添加 AI 注释」。', '继续后，预览即将发送的图片，选择支持图片的模型，也可以填写提示词。生成结果中的「原文」可返回网页。']
    }
  },
  {
    icon: IconArrowUpRight,
    en: {
      title: 'Save a copy to share',
      body: 'A saved copy is an editable .pagem with your attachments and AI chat history. Your API keys and browser sessions stay on this device.',
      actions: ['Use File → Save Copy… and choose a new location. The recipient can open the file directly. Reading progress stays on your device.', 'To send just one document or video, use Export Current File in its content page header.']
    },
    'zh-CN': {
      title: '保存并分享笔记副本',
      body: '副本是一份可编辑的 .pagem 文件，包含附件和 AI 对话记录。API 密钥和浏览器会话保存在本机。',
      actions: ['选择「文件 → 保存副本…」，再选一个新位置。接收方可直接打开副本，阅读位置留在自己的设备上。', '如果只想分享一份文档或视频，点相应内容页标题栏的「导出当前文件」。']
    }
  },
  {
    icon: IconSparkle,
    en: {
      title: 'Try AI when you need it',
      body: 'Settings → Configure API connects PageMesh to your chosen AI provider. Enter the provider, model, Base URL, and API key as required.',
      actions: ['Create an AI Chat to ask questions. Use Reference Pages to share other pages from this notebook with the model.', 'Try Help → User Guide for step-by-step instructions, including how to import files, recover a page, or let AI act on your notebook.']
    },
    'zh-CN': {
      title: '在需要时使用 AI',
      body: '打开「设置 → 配置 API」，按服务商要求填写服务商、模型、Base URL 和 API 密钥。',
      actions: ['新建「AI 对话」来提问。如果需要让模型阅读笔记本中的其他页面，可在「参考页面」中勾选。', '打开「帮助 → 教程文档」，可查看导入资料、恢复页面和让 AI 操作笔记本等任务的详细步骤。']
    }
  }
] as const

export function QuickTour({ onClose }: { onClose: () => void }): JSX.Element {
  const [index, setIndex] = useState(0)
  const language = useLanguage()
  const { icon: Icon, [language]: { title, body, actions } } = steps[index]!
  const last = index === steps.length - 1
  return (
    <HelpDialog className="tour-dialog" label={t('开始使用 PageMesh')} onClose={onClose}>
      <div className="tour-plate" data-step={index} aria-hidden="true">
        <PaperLight />
        <span className="tour-insignia"><Icon /></span>
      </div>
      <button className="icon-btn tour-close" type="button" aria-label={t('关闭引导')} onClick={onClose}><IconClose /></button>
      <section className="tour-copy">
        <div className="tour-position" aria-label={t('第 {0} 步，共 {1} 步', index + 1, steps.length)}>
          <span>{String(index + 1).padStart(2, '0')} / {String(steps.length).padStart(2, '0')}</span>
          <div aria-hidden="true">{steps.map((step, i) => <i key={step.en.title} className={i <= index ? 'is-current' : ''} />)}</div>
        </div>
        <div className="tour-step" key={title} aria-live="polite">
          <h2>{title}</h2>
          <p>{body}</p>
          <ol>{actions.map((action) => <li key={action}>{action}</li>)}</ol>
        </div>
        <footer>
          <button className="btn btn-ghost" type="button" onClick={index === 0 ? onClose : () => setIndex(index - 1)}>
            {index === 0 ? t('跳过') : t('上一步')}
          </button>
          <button className="btn btn-primary" type="button" data-initial-focus onClick={last ? onClose : () => setIndex(index + 1)}>
            {last ? t('完成') : t('下一步')}<IconArrowUpRight width={16} height={16} />
          </button>
        </footer>
      </section>
    </HelpDialog>
  )
}
