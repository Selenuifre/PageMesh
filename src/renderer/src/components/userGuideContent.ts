import type { Language } from '../lib/language'

interface Chapter {
  title: string
  intro: string
  steps: string[]
  tip?: string
}

export const guide: Record<Language, Chapter[]> = {
  en: [
    {
      title: 'Create your first notebook',
      intro: 'A notebook is an editable .pagem file for one project, course, or topic. It stores your pages, relationships, imported files, and workspace layout.',
      steps: [
        'On the home screen, select New Notebook. Enter a title such as “Biology revision”, select Create, then choose a folder and name for your .pagem file.',
        'The workspace opens with Connections, a read-only map of the pages in this notebook, beside an empty pane.',
        'To resume later, use Open Notebook from the home screen, select it under Recently Opened, or double-click its .pagem file in Windows. Different notebooks open in their own windows.',
        'Use File → Rename Notebook to change the displayed title. To rename or move the file itself, close the notebook window and make the change in File Explorer.'
      ]
    },
    {
      title: 'Write and rename a page',
      intro: 'A page has a title and at least one content page. A content page is the material you see, such as Markdown, a mind map, a file, a website, or an AI chat.',
      steps: [
        'Click + at the top right to create a Markdown page. Double-click its title, type “Cell notes”, and press Enter.',
        'Click in the body and type. Start a line with # and a space for a heading, or - and a space for a bullet. Surround a phrase with ** on both sides to make it bold.',
        'Edits save automatically. Close the pane with × and find “Cell notes” again through the magnifying glass (Open Page). Closing a pane leaves the page in the notebook.'
      ],
      tip: 'Use the Summary icon in the page header to add a short description. Page List searches both titles and summaries.'
    },
    {
      title: 'Arrange your workspace',
      intro: 'A pane is a window within the workspace. You can open a source in one pane and write in another. The layout is the arrangement of panes.',
      steps: [
        'Open View → Pane Layout. Each preview shows the size and position of its panes. Try Side by Side for two equal panes, Wide Left for a source with notes beside it, or Three Columns for comparison.',
        'Use Open in an empty pane to choose what goes there. You can also right-click a blank workspace area to create or open a page at that spot.',
        'Hold the handle at the top left of a pane to move it. Drag its bottom-right corner to resize it. Select Restore Layout in the top toolbar to return to the preset geometry.'
      ],
      tip: 'If the new layout has fewer panes, open the pages that no longer fit from the page picker.'
    },
    {
      title: 'Import a file or open a website',
      intro: 'File pages let you study material in the workspace. A Link Page saves a website address for you to open again.',
      steps: [
        'To import files, use File → Import Files or drag files into the workspace. A PDF, Word document, slide deck, image, or local video is copied into the .pagem file. You can cancel from the import progress indicator.',
        'To save a website, click the magnifying glass at the top right (Open Page), then select Link Page along the bottom. Paste the full https:// address, add a name if you want, and select Create.',
        'If the pane shows a browser selector, choose an installed browser and select Browse Here. It uses that browser’s existing profile. On supported publishers, Reading Mode opens the article in PageMesh’s own reader.',
        'Use the outward-arrow icon in the page header to open the URL in the external browser.'
      ],
      tip: 'Importing a PowerPoint 97–2003 .ppt requires LibreOffice. PageMesh embeds both the original and a read-only preview. Recipients can read it offline. A local video can be up to 20 GiB. Images can be up to 64 MiB and 64 megapixels, with no side over 32,768 pixels. Each PDF, DOCX, PPT, or PPTX can be up to 512 MiB. A notebook can grow to 32 GiB.'
    },
    {
      title: 'Share a notebook or export one file',
      intro: 'Save Copy is for handing over the whole notebook. Export Current File saves just the selected content page or attachment.',
      steps: [
        'In the notebook window, choose File → Save Copy…, then choose a new filename and location. Continue editing your original as usual after the copy finishes.',
        'The copy contains the notebook’s pages, relationships, marks, annotations, local attachments, and AI chat history. Reading progress, API keys, the password vault, global settings, and browser sessions stay on your device.',
        'The recipient can open the copy directly with PageMesh. Local material is available offline. Websites and linked videos still use the recipient’s internet connection and login.',
        'To export just one item, open its content page and select Export Current File in the header. Markdown exports the current text. Word exports a document with PageMesh annotations appended. Images, local videos, PDFs, and PowerPoint files can be saved in their original format.'
      ],
      tip: 'You can copy a .pagem in File Explorer after closing its editing windows. If PageMesh quit unexpectedly, reopen the file in place to let it recover, then close it before copying. Use Save Copy for a shareable copy that excludes deleted pages.'
    },
    {
      title: 'Capture and annotate a webpage',
      intro: 'A screenshot lets an image-capable AI model interpret a diagram, slide, or part of a page. The image and the AI response are saved together on an annotation page.',
      steps: [
        'Open the website inside its pane and scroll to the part you want. In the bar directly above the webpage, select Screenshot for AI Annotation. The preview freezes the visible webpage.',
        'Drag a rectangle around the area you want the model to see. Use Entire Screenshot to clear the crop. Select Continue to AI Annotation and check the image shown.',
        'Select a model that accepts images. Add a specific prompt, such as “Explain the arrows and labels in this diagram”, then select Generate AI Annotation. You can cancel while preparing the capture.',
        'The annotation page’s Source button returns to the webpage. In the webpage’s Screenshot Annotations strip, click a marker to reopen the note. Right-click a marker and choose Regenerate Annotation to reuse the saved crop with a new prompt.'
      ],
      tip: 'If capture is unavailable, wait for the page to load and make sure its pane is visible. A paused video frame is easier to select.'
    },
    {
      title: 'Excerpt or annotate a specific passage',
      intro: 'An excerpt saves part of the original. An AI annotation also adds an explanation. Both connect back to the source page.',
      steps: [
        'Select a sentence in your Markdown notes or in a supported document viewer. In a mind map, select a node. For an imported image, use Region to draw a rectangle. For a local video, pause at the frame you want.',
        'Choose Excerpt to copy the selection into a new page, or Generate AI Annotation to send the selection and an optional prompt to your configured model.',
        'Click the small annotation marker on the source to open the result. Use Source on the result to return. Right-click the marker to regenerate the existing annotation. The original stays visible during generation. Choose Undo Regeneration from the marker menu to restore the previous version before quitting PageMesh.',
        'For a highlight in place, right-click a text selection and choose Mark. Use the two mark arrows in the content page header to jump between marks. Select the same passage to remove the mark. Settings → Mark Settings controls the highlight and underline.',
        'When you close and reopen a content page, PageMesh resumes your reading position on this device. A video opens at the last position and stays paused.'
      ]
    },
    {
      title: 'Connect a note to a source page',
      intro: 'References point from a note to the pages it relies on. Reasoning shows the reverse relationship. Connections displays the relationships across your notebook.',
      steps: [
        'On “Cell notes”, choose References (the chain icon), then Choose References. Find and tick the page that supports your notes. Close the picker when done.',
        'Open the referenced page and choose Reasoning to see “Cell notes” listed there. Select a title in either menu to jump to that page.',
        'Choose View → Open Connections. Use Find Node in its sidebar to locate a page in the graph. Click the node to open its page.'
      ],
      tip: 'Use a reference to keep two pages independent while showing how they are related.'
    },
    {
      title: 'Put notes and a mind map under one title',
      intro: 'A composite page groups multiple content pages. A page such as “Cells” could contain both Markdown notes and a mind map.',
      steps: [
        'Use File → New Mind Map. Select the root node and use Add Child Node in the sidebar or press Enter. Use F2 to rename the selected node. Search for nodes from the sidebar.',
        'Open the page whose title you want to retain. Choose Content Pages (the merge icon) → Merge Pages. Choose the other page.',
        'A counter like 2 / 3 shows which content page you’re viewing. The inner arrows switch content pages, and the outer arrows change their position in the group.',
        'If you merged the wrong pages, use Edit → Undo Structural Action while that merge is the latest structural change.'
      ]
    },
    {
      title: 'Find, close, and recover pages',
      intro: 'Use the page picker to open something. Use Page List to see what’s in the notebook and manage deleted pages.',
      steps: [
        'Click Open Page at the top right, or Open inside a particular pane. Start typing a page title in the search box and choose the result.',
        'For an inventory of the notebook, select View → Page List. Use the trash icon next to a page or in its header to delete it.',
        'To recover a page, use Undo Delete when it appears or open View → Page List → Deleted and choose Restore Page. Recovery is available until you exit PageMesh.'
      ]
    },
    {
      title: 'Set up AI and start a chat',
      intro: 'PageMesh calls the AI service you configure. The model and provider you select determine which features are available.',
      steps: [
        'Open Settings → Configure API. Pick a provider and enter a model, its Base URL, and your API key as required. Save the configuration.',
        'Open the page picker and choose New AI Chat. Select the provider and model in the chat pane and enter a question. Press Enter to send or Shift+Enter for a new line.',
        'The current content page and its composite group are the default reference when a source is available. Use Reference Pages to share additional pages, and review any request to use other material.',
        'Use Web Search and Reasoning Effort below the chat box when your model supports them. For generated annotations, set those options separately in Settings → Automatic AI Annotations.'
      ]
    },
    {
      title: 'Ask AI to operate PageMesh',
      intro: 'Switch the chat composer to Operate PageMesh to turn a natural-language instruction into actions in the current notebook.',
      steps: [
        'Select Operate PageMesh and choose AI Operation Permissions. View Only can find and open pages. Confirm Before Writing previews changes. Run Automatically can apply routine actions when validation passes.',
        'Name your target precisely. Try “Create a mind map summarizing Cell notes, then open it.” Select the reference page if the model needs to read it.',
        'Review any preview and confirm it when it matches your intent. Open linked pages from the chat result. If an Undo button is offered, it can reverse the operation while its changes can still be safely reverted.'
      ]
    },
    {
      title: 'Change preferences and find help again',
      intro: 'You can return to these instructions whenever you need them.',
      steps: [
        'Use Settings → Language to switch between English and Simplified Chinese. Change light or dark mode from View.',
        'Use Settings → Workspace Background to choose a shared image and adjust its opacity. The image is composed across the workspace and visible in applicable content panes.',
        'Use Help → Quick Tour for the introduction, or Help → User Guide to open these instructions beside your work. Close the guide with × to return to the pane underneath.'
      ]
    }
  ],
  'zh-CN': [
    {
      title: '创建第一本笔记本',
      intro: '一本笔记本是一份可编辑的 .pagem 文件，可以对应一个项目、一门课或一个主题。页面、关系、导入的附件和工作区布局都保存在文件中。',
      steps: [
        '在首页点击「新建笔记本」，输入「生物复习」之类的标题，点「创建」，然后选择 .pagem 文件的保存目录和文件名。',
        '进入工作区后，默认会看到「脉络」与一个空窗格。「脉络」是这个笔记本的只读关系图。',
        '下次可以在首页选「打开笔记本」，在「最近打开」中选择，或在 Windows 中双击 .pagem 文件继续编辑。不同笔记本分别在各自的窗口打开。',
        '选择「文件 → 重命名笔记本」可修改显示标题。如果要改文件名或移动文件，请先关闭笔记本窗口，再用文件资源管理器操作。'
      ]
    },
    {
      title: '写一张页面并重命名',
      intro: '页面有一个标题，至少包含一张内容页。内容页就是窗格里实际显示的材料，例如 Markdown、思维导图、文件、网页或 AI 对话。',
      steps: [
        '点击右上角的 + 创建 Markdown 页。双击页面标题，输入「细胞笔记」，按 Enter 完成重命名。',
        '点击正文开始输入。行首写 # 再加空格可创建标题，写 - 再加空格可创建列表。在一段文字左右各加两个星号可以加粗。',
        'PageMesh 会自动保存编辑。点击窗格的 × 后，可以通过右上角的放大镜「打开页面」再次找到「细胞笔记」。关闭窗格后，页面仍保存在笔记本里。'
      ],
      tip: '点击页面标题栏中的「摘要」可添加简短说明。「页面列表」可以搜索标题和摘要。'
    },
    {
      title: '安排工作区',
      intro: '窗格是工作区内的显示区域。你可以在一侧打开资料，在另一侧写笔记。窗格如何排列，就是布局。',
      steps: [
        '打开「视图 → 窗格布局」。每张缩略图都表示窗格的位置和大小。选「左右」让两页等宽，选「左侧主窗格」边读边记，或选「三列」对比三份材料。',
        '在空窗格点「打开」，选择要放到这里的页面。也可以右键工作区的空白位置，在那里新建或打开页面。',
        '按住窗格左上角的手柄可移动窗格，拖动右下角可改变大小。点击顶部的「恢复布局」可恢复所选预设的排列。'
      ],
      tip: '切换到窗格更少的布局时，暂时放不下的页面仍可从「打开页面」重新打开。'
    },
    {
      title: '导入文件或打开网站',
      intro: '文件导入后可以在工作区中阅读。「链接页」会保存网址，方便以后再次打开。',
      steps: [
        '选择「文件 → 导入文件」，也可以直接拖入文件。PDF、Word 文档、演示文稿、图片和本地视频会复制到 .pagem 文件中。导入进度提示里可以取消操作。',
        '点击右上角的放大镜「打开页面」，再点弹窗底部的「链接页」。粘贴以 https:// 开头的完整网址，可填写名称，最后点「创建」。',
        '如果窗格出现浏览器选择器，选择一款已安装的浏览器并点「在此浏览」。浏览器会沿用已有配置。支持的出版方页面也可以切换到「长文阅读」。',
        '需要在外部浏览器打开时，点击页面标题栏的斜向箭头。'
      ],
      tip: '导入 PowerPoint 97–2003 的 .ppt 文件需要本机安装 LibreOffice。PageMesh 会嵌入原件和只读预览，接收方可离线阅读。单个本地视频上限 20 GiB，单张图片上限 64 MiB 和 6400 万像素，单边不得超过 32768 像素。PDF、DOCX、PPT/PPTX 单个上限 512 MiB，整本笔记上限 32 GiB。'
    },
    {
      title: '分享整本笔记或导出单个文件',
      intro: '「保存副本」可分享整本笔记。「导出当前文件」适合只另存某一张内容页或某一个附件。',
      steps: [
        '在笔记本窗口选择「文件 → 保存副本…」，再指定一个新的文件名和位置。副本保存完成后，你可以继续在原笔记本中工作。',
        '副本包含页面、关系、标记、注释、本地附件和 AI 对话记录。阅读进度、API 密钥、密码库、全局设置和浏览器会话保存在你自己的设备上。',
        '接收方可用 PageMesh 直接打开副本。本地资料可以离线阅读，网页和网络视频仍使用接收方自己的网络和登录状态。',
        '只需要其中一份资料时，打开其内容页，点击标题栏的「导出当前文件」。Markdown 导出当前正文，Word 导出时可附上 PageMesh 注释，图片、本地视频、PDF 和演示文稿可按原格式另存。'
      ],
      tip: '关闭编辑窗口后，也可以在文件资源管理器中复制 .pagem。如果程序曾异常退出，请先在原位置重新打开文件完成恢复，关闭后再复制。要分享一份已排除删除页面的笔记，请用「保存副本」。'
    },
    {
      title: '截取网页并添加 AI 注释',
      intro: '遇到网页中的图表、幻灯片或视频画面时，可以让支持图片的模型解释。截图和解释会一起保存到注释页。',
      steps: [
        '在窗格里打开网站，滚动到要截取的位置。在网页正上方的工具栏点击「截图并添加 AI 注释」，预览会冻结当时可见的网页。',
        '拖动鼠标框选想交给模型看的部分。点「使用整个截图」可移除框选。再点「继续生成 AI 注释」，检查将发送的图片。',
        '选择支持图片输入的模型。可以输入提示词，例如「解释图中箭头和标签的含义」，然后点「生成 AI 注释」。准备过程中可以随时取消。',
        '在注释页点击「原文」回到网页。网页下方的「截图注释」栏会显示标记，点击可以重新打开注释，右键选择「重新生成注释」可用原截图重新提问。'
      ],
      tip: '如果暂时无法截图，请让窗格保持可见并等网页加载完成。截取视频画面前可先暂停。'
    },
    {
      title: '摘录或注释一段原文',
      intro: '摘录保存原文片段。AI 注释还会附上模型生成的解释。两种方式都会链接到资料页。',
      steps: [
        '在 Markdown 或支持选择文字的文档中选中一句话。也可以选中思维导图节点，在导入的图片中用「区域」框选，或在本地视频中暂停到某一帧。',
        '选「摘录」会把选中的内容复制到新页面。选「生成 AI 注释」会将选区和可选提示词发送给配置好的模型。',
        '通过资料页上的注释标记打开结果，再用结果页的「原文」返回。右键菱形标识可以重新生成原有注释，生成期间可继续阅读上一版。退出 PageMesh 前，可用同一个菜单的「撤回重新生成」恢复上一版。',
        '只想高亮时，右键选区并选择「标记」。内容页标题栏的两个标记箭头可以逐处跳转。再次选择同一段即可移除标记。「设置 → 标记设置」可调整高亮和下划线。',
        '关闭再打开内容页时，PageMesh 会在本机恢复上次阅读位置。视频恢复到上次时间点并保持暂停。'
      ]
    },
    {
      title: '建立引用并查看脉络',
      intro: '「引用」从笔记指向它依据的页面，「推理」从资料指回使用它的笔记。「脉络」将笔记本里的关系显示成图。',
      steps: [
        '在「细胞笔记」标题栏点链条图标「引用」，再点「引用自界面」。搜索并勾选作为依据的资料页。',
        '打开被引用的资料页，在「推理」中就可以看到「细胞笔记」。点击关系菜单里的任意标题可跳转。',
        '选择「视图 → 打开脉络」，在左侧工具栏使用「查找节点」定位页面。点击节点可打开对应页面。'
      ],
      tip: '希望两张页面各自独立，又需要说明它们的联系时，可以用引用。'
    },
    {
      title: '把笔记和导图组成一页',
      intro: '组合页把多张内容页归到一个标题下。例如在「细胞」标题下同时存放笔记和导图。',
      steps: [
        '选择「文件 → 新建思维导图」。选中根节点，点侧边栏的「添加子节点」或按 Enter。按 F2 可重命名选中的节点，也可用侧边栏查找节点。',
        '打开要保留标题的页面，点「内容页 → 合并页面」，选择要并入的另一页。',
        '合并后，2 / 3 一类的页码表示正在看第几张内容页。内侧箭头负责切换，外侧箭头调整当前内容页的位置。',
        '如果合错了，且合并仍是最近一次结构操作，可通过「编辑 → 撤销结构操作」撤销。'
      ]
    },
    {
      title: '查找、关闭和恢复页面',
      intro: '「打开页面」用来找一张页面。「页面列表」可以浏览整个笔记本，也能恢复已删除的页面。',
      steps: [
        '点右上角的「打开页面」，或在指定窗格内点「打开」。在搜索框输入页面标题的一部分，然后选中结果。',
        '查看笔记本内所有普通页面时，选择「视图 → 页面列表」。可用列表中或页面标题栏的垃圾桶按钮删除页面。',
        '误删时可点「撤回删除」，也可在「视图 → 页面列表 → 已删除」中点击「恢复页面」。退出 PageMesh 前都可以找回。'
      ]
    },
    {
      title: '配置并开始 AI 对话',
      intro: 'PageMesh 会调用你配置的 AI 服务。能否使用图片、联网搜索或不同推理强度取决于所选服务商和模型。',
      steps: [
        '打开「设置 → 配置 API」。选择服务商，按要求填写模型、Base URL 和 API 密钥，再保存配置。',
        '从页面选择器底部新建「AI 对话」，在对话页选择服务商和模型。输入问题，按 Enter 发送，或用 Shift+Enter 换行。',
        '有当前资料时，默认参考当前内容页及其组合页。可通过「参考页面」额外勾选。需要引用其他资料时，请检查页面并同意或拒绝。',
        '有需要时，在对话框下方调整「联网搜索」和「推理强度」。自动生成注释使用「设置 → AI 自动注释」中的独立选项。'
      ]
    },
    {
      title: '让 AI 操作 PageMesh',
      intro: '在 AI 对话中切换到「操作 PageMesh」，可以通过自然语言描述要在当前笔记本执行的操作。',
      steps: [
        '切换模式后，选择「AI 操作权限」。「仅查看」可查找和打开页面，「写入前确认」会预览改动，「自动执行」会在通过校验后直接完成常规操作。',
        '描述任务时说清页面名称。例如「把《细胞笔记》整理成一张思维导图，再打开它」。需要阅读其他资料时，可先勾选参考页。',
        '检查预览中的目标与改动，确认后执行。结果中有可跳转的页面链接。如果显示「撤回」且操作仍能安全恢复，可以整批撤回。'
      ]
    },
    {
      title: '更改偏好与重新打开帮助',
      intro: '遇到忘记的操作时，可以随时回到这里查找。',
      steps: [
        '打开「设置 → 语言」切换英语和简体中文。通过「视图」切换浅色或深色主题。',
        '打开「设置 → 工作区背景」，选择图片并调整不透明度。图片按整个工作区排布，在适用的内容窗格中显示。',
        '打开「帮助 → 引导」可重看入门介绍，打开「帮助 → 教程文档」可在工作区内阅读本文。点击教程的 × 可回到原窗格。'
      ]
    }
  ]
}
