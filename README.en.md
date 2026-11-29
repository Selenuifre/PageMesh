# PageMesh

[简体中文](README.md) · English

A local-first Windows app for reading and taking notes side by side, with annotations that link back to their sources. Each notebook is stored as a self-contained `.pagem` file.

## Features

- **Multi-pane workspace.** Open Markdown notes, mind maps, PDFs, Word documents, PowerPoint presentations, images, videos, and web pages side by side. Move and resize panes or open a page in a separate window.
- **Excerpts and annotations.** Annotate a text selection, mind map node, image region, video frame, or web page screenshot, then jump back to the source.
- **Composite pages and relationships.** Group related content under one title, connect pages through References and Reasoning, and browse the notebook in the read-only Connections graph.
- **Portable notebooks.** Open and edit `.pagem` files directly. Local attachments are stored with the notebook, while web pages and online videos are saved as links.
- **Optional AI.** Connect your own model provider for chat, annotations, and permission-controlled actions in the current notebook. Supported providers include OpenAI-compatible APIs, Anthropic, Gemini, DeepSeek, and Kimi.

## Installation

The Windows x64 installer is named `PageMesh-Setup-1.0.0-x64.exe`. Download it from the repository’s **Releases** page once published, or build it from source.

## Quick start

1. In the notebook library, select **New Notebook**, enter a title, and choose where to save the `.pagem` file. To resume work, select **Open Notebook** or double-click the file.
2. Drag a PDF or another source into the workspace and create a Markdown page in an empty pane. Select a passage and choose **Excerpt** to save it with a link to the source.
3. Open **Help → User Guide** for the full guide or **Help → Quick Tour** to revisit the introduction. The interface defaults to English. Switch to Simplified Chinese under **Settings → Language**.

To share an entire notebook, choose **File → Save Copy…**. The copy includes pages, relationships, annotations, local attachments, and AI chat history. The recipient can open it directly in PageMesh.

## Run from source

Requirements are Windows, Node.js 22.12 or later, and pnpm. Run these commands from the repository root.

```powershell
pnpm install
pnpm dev
```

Run `pnpm dist` to build the Windows x64 installer in `dist/`.

## Project documentation

- [Architecture](docs/ARCHITECTURE.md) (Simplified Chinese)
- [Third-party components and assets](docs/THIRD-PARTY.md) (Simplified Chinese)
