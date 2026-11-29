export type SampleLanguage = 'en' | 'zh-CN'

export const SAMPLE_NOTEBOOK = {
  en: {
    name: 'PageMesh sample notebook',
    sourceTitle: 'Observing a courtyard',
    guideTitle: 'Notes from the courtyard',
    quote: 'The bench under the maple stayed in shade until noon.',
    source: (quote: string) => `# Field observations

${quote}

A second bench near the entrance received direct sun. Both benches were empty when the courtyard opened. By midmorning, three people had sat under the maple and one had used the bench near the entrance.

These are invented observations for the sample notebook. Weather, seating distance and time of day could all affect the result.`,
    guide: `# From an observation to a note

The source describes a small fictional study. In the source pane, click the annotation marker beside the sentence about the maple. In the excerpt, use **Source** in the title bar to return to the field observations.

This page has a **Reference** to those observations. Open the reference icon to follow that link. From **View → Open Connections**, you can see the same relationship in the notebook graph.

## A question to explore

Do people prefer shade, or was the shaded bench simply closer to where they were going? Add a page with a follow-up observation, then connect it to this one with a **Reasoning** relationship.

This is the first of two content pages. Use the arrows beside the page number to open the mind map.`,
    nodes: ['Courtyard study', 'Observations', 'Possible explanations', 'Next visit']
  },
  'zh-CN': {
    name: 'PageMesh 示例笔记本',
    sourceTitle: '庭院观察记录',
    guideTitle: '庭院观察笔记',
    quote: '枫树下的长椅一直到中午都在树荫里。',
    source: (quote: string) => `# 观察记录

${quote}

入口附近的另一张长椅则被阳光直射。刚开门时，两张长椅都空着。到了上午十点左右，枫树下先后坐过三人，入口附近坐过一人。

这些观察是为示例编写的虚构资料。天气、长椅位置和时间都可能影响结果。`,
    guide: `# 从一条观察写成一页笔记

旁边的原文记录了一次虚构的实地观察。点击枫树那句话旁边的菱形标记可打开摘录。在摘录标题栏点击「原文」，可以回到观察记录。

这张笔记通过「引用」连到观察记录。点击标题栏的引用图标可以查看这条关系，在「视图 → 打开脉络」也能看到它。

## 下一次该观察什么

人们是偏爱树荫，还是正好更常经过枫树？试着新建一页补充观察，再用「推理」把它和这张笔记连起来。

这是组合页的第一个内容页。点击页码旁的箭头可查看思维导图。`,
    nodes: ['庭院观察', '记录现象', '比较解释', '复访计划']
  }
} as const
