# PageMesh

[简体中文](README.md) · English

A local-first Windows app for reading and taking notes side by side, with annotations that link back to their sources. Each notebook is stored as a self-contained `.pagem` file.

## Features

- **Multi-pane workspace.** Open Markdown notes, mind maps, PDFs, Word documents, PowerPoint presentations, images, videos, and web pages side by side. Move and resize panes or open a page in a separate window.
- **Reading progress and marks.** Resume a content page where you left off. Text marks travel with the notebook, and you can jump between marks in the current content page.
- **Excerpts and annotations.** Annotate a text selection, mind map node, image region, video frame, or web page screenshot, then jump back to the source. You can undo an AI annotation regeneration until you quit the app.
- **Composite pages and relationships.** Group related content under one title, connect pages through References and Reasoning, and browse the notebook in the read-only Connections graph.
- **Portable notebooks.** Open and edit `.pagem` files directly. Local attachments are stored with the notebook, while web pages and online videos are saved as links.
- **Optional AI.** Connect your own model provider for chat, annotations, and permission-controlled actions in the current notebook. Supported providers include OpenAI-compatible APIs, Anthropic, Gemini, DeepSeek, and Kimi.

## Installation

Download the Windows x64 installer from [GitHub Releases](https://github.com/Selenuifre/PageMesh/releases). The current source version is 1.1.0.

## Quick start

1. In the notebook library, select **New Notebook**, enter a title, and choose where to save the `.pagem` file. To resume work, select **Open Notebook** or double-click the file.
2. Drag a PDF or another source into the workspace and create a Markdown page in an empty pane. Select a passage and choose **Excerpt** to save it with a link to the source, or right-click and choose **Mark** to highlight it in place.
3. Open **Help → User Guide** for the full guide or **Help → Quick Tour** to revisit the introduction. The interface defaults to English. Switch to Simplified Chinese under **Settings → Language**.

To share an entire notebook, choose **File → Save Copy…**. The copy includes pages, relationships, marks, annotations, local attachments, and AI chat history. Reading progress stays on each device.

Importing a PowerPoint 97–2003 presentation (.ppt) requires LibreOffice on the importing device. The notebook stores the original file and a read-only preview that recipients can view offline in PageMesh.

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
