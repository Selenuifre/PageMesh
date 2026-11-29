# PageMesh

简体中文 · [English](README.en.md)

PageMesh 是一款面向 Windows 的本地笔记应用。你可以在同一个工作区并排阅读资料和编辑笔记，将摘录链接回原文，并用关系图浏览笔记之间的联系。每本笔记保存为一个独立的 `.pagem` 文件。

## 功能

- **多窗格工作区**：并排打开 Markdown、思维导图、PDF、Word、PowerPoint、图片、视频和网页。窗格可以移动、调整大小，也可以弹出为独立窗口。
- **摘录与注释**：从文档选区、导图节点、图片区域、视频帧或网页截图创建注释，从注释页返回对应的原文。
- **组合页与页面关系**：将多个内容页归到一个标题下，用「引用」和「推理」组织页面，在只读关系图「脉络」中查找和跳转。
- **独立笔记文件**：直接打开并编辑 `.pagem` 文件。本地附件随笔记保存，网页和网络视频保留网址。
- **可选 AI**：配置自己的模型服务，用于对话、生成注释或按权限操作当前笔记。支持 OpenAI 兼容接口、Anthropic、Gemini、DeepSeek 和 Kimi。

## 安装

Windows x64 安装包名为 `PageMesh-Setup-1.0.0-x64.exe`。发布后可从 GitHub 仓库的 **Releases** 页面下载，也可以按下文从源码构建。

## 快速开始

1. 在笔记库选择 **New Notebook**，填写标题并选择 `.pagem` 文件的保存位置。以后可以通过 **Open Notebook** 或双击该文件继续编辑。
2. 将 PDF 或其他资料拖入工作区，再在空窗格中创建一张 Markdown 页。选中原文片段后，选择 **Excerpt** 创建可跳回来源的摘录。
3. 在 **Help → User Guide** 打开完整教程，或通过 **Help → Quick Tour** 重看引导。界面默认使用英文，可在 **Settings → Language** 切换简体中文。

要分享整本笔记，选择 **File → Save Copy…**。副本包含页面、关系、注释、本地附件和 AI 对话记录。接收方可以直接在 PageMesh 中打开。

## 从源码运行

需要 Windows、Node.js 22.12 或更高版本及 pnpm。在仓库根目录运行：

```powershell
pnpm install
pnpm dev
```

运行 `pnpm dist` 可生成 Windows x64 安装包，输出目录为 `dist/`。

## 项目文档

- [项目架构](docs/ARCHITECTURE.md)
- [第三方组件与素材](docs/THIRD-PARTY.md)

