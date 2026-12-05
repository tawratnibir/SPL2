---
title: GemSP Story Point Estimator
emoji: 📐
colorFrom: indigo
colorTo: blue
sdk: gradio
app_file: app.py
python_version: "3.12"
pinned: false
---

# GemSP Story Point Estimator

This Space serves the full-dataset GemSP regression bundle trained with frozen
`Qwen/Qwen3-Embedding-4B` features. It exposes both a Gradio interface and the
Gradio `predict` API endpoint.

The application intentionally refuses to start with the older 200-row Gemini
test bundle or an incomplete/corrupted artifact.
