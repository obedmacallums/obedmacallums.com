# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a personal blog built with AstroPaper, an Astro-based blog theme. The site is deployed at https://obedmacallums.com/ and focuses on web development, programming, and technology content.

## Architecture

### Framework & Technologies
- **Main Framework**: Astro v6.3 (content layer, built-in i18n routing)
- **Styling**: TailwindCSS 3 via PostCSS (`postcss.config.cjs`)
- **Components**: React (for interactive components like Search)
- **Content Management**: Astro Content Collections with markdown files
- **Build Tools**: TypeScript, ESLint, Prettier
- **Deployment**: Static site generation

### Key Directories
- `src/content/blog/` - All blog posts as markdown files
- `src/components/` - Reusable Astro and React components
- `src/layouts/` - Page layout templates
- `src/pages/` - Route definitions and special pages (RSS, sitemap, OG images)
- `src/utils/` - Utility functions for post processing, OG image generation
- `public/` - Static assets (images, favicon, etc.)

### Content Architecture
- Blog posts use Astro Content Collections with strict schema validation
- Posts support frontmatter with: title, description, pubDatetime, tags, featured status, draft status
- Dynamic OG image generation for blog posts using Satori
- RSS feed and sitemap automatically generated
- Fuzzy search implemented with Fuse.js

### Theme Configuration
- Site configuration in `src/config.ts` (SITE, LOGO_IMAGE, SOCIALS); languages in `src/i18n/locales.json`
- Content schema defined in `src/content.config.ts`
- Astro configuration in `astro.config.ts` with integrations and markdown processing

## Development Commands

All commands run from project root:

### Core Development
- `npm run dev` - Start development server at localhost:4321
- `npm run build` - Build production site to ./dist/
- `npm run preview` - Preview production build locally

### Code Quality
- `npm run lint` - Run ESLint
- `npm run format:check` - Check code formatting with Prettier
- `npm run format` - Format code with Prettier
- `npm run sync` - Generate TypeScript types for Astro modules

### Docker (Alternative)
- `docker build -t astropaper .` - Build Docker image
- `docker run -p 4321:80 astropaper` - Run in Docker container
- `docker compose up -d` - Run with docker-compose

## Content Management

### Adding Blog Posts
1. Create new `.md` file in `src/content/blog/`
2. Include required frontmatter with ALL attributes from the template (see adding-new-post.md and las-format.md examples):
   - `author`: Author name (e.g., "Obed Macallums")
   - `pubDatetime`: Publication date in ISO 8601 format (e.g., "2025-01-10T10:21:00Z")
   - `modDatetime`: Last modification date in ISO 8601 format (optional, for updated posts)
   - `title`: Post title
   - `slug`: URL slug (optional, auto-generated from title if not provided)
   - `featured`: Boolean for featured status (true/false)
   - `draft`: Boolean for draft status (true/false)
   - `tags`: Array of relevant tags
   - `description`: Detailed description of the post content
3. Optional additional attributes: ogImage, canonicalURL
4. **IMPORTANT**: Frontmatter attributes must be in the exact order shown in `src/content/blog/adding-new-post.md`
5. Content supports standard markdown with remark plugins (TOC, collapse sections)

### Post Schema Requirements
- `pubDatetime` must be a valid Date
- `tags` defaults to ["others"] if not specified
- `ogImage` must be at least 1200x630 pixels if provided
- `author` defaults to site author from config

### Featured Posts
Set `featured: true` in frontmatter to display on homepage featured section.

## Styling & Customization

### Theme System
- Light/dark mode supported (configurable in src/config.ts)
- Uses Tailwind with custom color schemes
- Syntax highlighting with Shiki (light: min-light, dark: night-owl)

### Component Architecture
- Astro components for static content (.astro files)
- React components for interactive features (.tsx files)
- Shared utilities in src/utils/ for common operations

### Social Integration
Configure social links in `src/config.ts` SOCIALS array. Set `active: true` to display.

## Build & Deployment Notes

- Site generates static files suitable for any static host
- Requires Node >= 22.12 (Astro 6)
- Optimized for performance with Vite build optimizations
- Excludes @resvg/resvg-js from Vite optimization due to binary dependencies

## Current Published Posts

The following blog posts are currently published on the site (not in draft status):

• Getting Started with PyTorch
• Advanced Git Commands: Power Tips for Developers
• Advanced Pandas Techniques for Data Analysis
• Advanced Techniques in PyTorch
• Understanding Docker Basics: A Comprehensive Guide
• Essential Git Commands with Examples
• Gmail Templates from Drive - Chrome Extension
• Privacy Policy - Gmail Templates from Drive
• Introduction to NumPy Library
• Introduction to FastAPI - Modern Python Web Framework
• Introduction to Kubernetes: Orchestrating Containers at Scale
• Introduction to Pandas
• Introduction to Streamlit
• Introduction to .LAS and .LAZ Point Cloud Formats
• Matplotlib Tutorial: A Comprehensive Guide
• Introduction to OpenCV: A Powerful Library for Computer Vision
• Understanding the .PLY Point Cloud Format
• Introduction to Plotly: Interactive Data Visualization in Python
• Introduction to Django: Python's Powerful Web Framework
• Introduction to Seaborn: Statistical Data Visualization in Python
• Machine Learning with Scikit-learn: A Comprehensive Guide
• Building APIs with FastAPI vs Django: A Comprehensive Comparison
• CI/CD with GitHub Actions: Automated Testing and Deployment
• Testing in Python with Pytest: A Complete Guide
• Docker Compose: Orchestrating Multi-Container Applications
• Point Cloud Registration with Open3D: A Complete Guide
• Gaussian Splatting vs. Traditional Photogrammetry
• Introduction to Django REST Framework: Building Modern APIs in Python
• Processing Point Clouds with PDAL
• Introduction to Hugging Face Transformers
• Fine-tuning LLMs with LoRA: A Practical Guide
• Semantic Segmentation of Point Clouds with PointNet++
• Serving ML Models in Production with FastAPI + ONNX
• COPC: Cloud Optimized Point Clouds for Streaming LiDAR
• Deploying a FastAPI Application to Kubernetes with GitHub Actions
• Rendering 3D Gaussian Splats in Open3D 0.20
• Agent Skills Meet MCP: Exposing Your Python Tools as Reusable Skills
• Point Cloud Foundation Models: Fine-tuning Sonata and Utonia for Segmentation
• Training Gaussian Splats from LiDAR with gsplat
• Feed-Forward 3D Reconstruction with Depth Anything 3: From Photos to Point Clouds
• Fine-tuning Gemma 4 with QLoRA on a Single GPU
• Upgrading PDAL Pipelines to 2.10: What Changed for Python Workflows

## Internationalization (en / es / pt)

English is the main language and the only one written by hand. Spanish (`es`, neutral Latin American, `es-419`) and Portuguese (`pt`, Brazilian, `pt-BR`) are generated automatically by the `deploy.yml` workflow with Claude Opus and committed directly to `main`.

- **URLs**: English stays at the root (`/posts/<slug>/`); translations live under `/es/...` and `/pt/...` with the same slug. Never change English URLs.
- **Generated files — never create or edit them by hand**: `src/content/blog/<locale>/*.md`, `src/content/pages/<locale>/*.md`, `src/i18n/ui/<locale>.json`. Each records the `sourceHash` of the English file it was made from; editing the English source makes the workflow retranslate it on the next push. Drafted or deleted posts have their translations pruned.
- **Do not create translations when writing a new post**: publish it in English only.
- **UI text**: every visible string goes in `src/i18n/ui/en.json` and is rendered with `useTranslations(locale)` (`src/i18n/ui.ts`). Do not hardcode UI copy in components.
- **Links**: build internal links with `localizePath(locale, path)` (`src/i18n/paths.ts`) or `postPath(locale, slug)` (`src/utils/i18n/posts.ts`); query posts with `getLocalePosts(locale)`, never a bare `getCollection("blog")` (it would mix languages).
- **Links inside posts**: write them as English paths (`/posts/<slug>/`). In translations the `rehypeLocalizeLinks` plugin (`src/i18n/links.mjs`) points them to the translated post when it exists and to the English one otherwise. Fragment links (`#heading`, or `/posts/<slug>/#heading`) are pointed at the translated heading in the same position.
- **Translation safety**: the translator writes only into `.i18n-out/`; `scripts/i18n/lib.mjs` (`applyTranslations`) copies a staged file into the repo only if its English source is unchanged since detection and it passes validation (same frontmatter apart from `title`/`description`; code blocks and inline code identical to the source — code, comments included, is never translated; same headings, images and links; no HTML that is not in the source). The body is checked on the same Markdown/HTML trees Astro renders (`scripts/i18n/markdown.mjs`), and the `rehypeLocalizeLinks` plugin also strips scripts, event handlers and `javascript:` URLs from translations at build time. A rejected or missing translation keeps the published one. A published translation that no longer passes the current validation (for example one made under older rules) is retranslated on the next run even if its English source did not change. Only plain `---` YAML frontmatter is parsed (`parseFrontmatter`): never call `gray-matter` directly on translator output. Validation and the build run in a read-only job; the job that pushes only applies the resulting patch of translation files, and drops it if `main` moved meanwhile.
- **Drafting or deleting an English post** hides its translations immediately (`getLocalePosts` requires a published English source); the workflow then prunes the files.
- **Pages**: English routes in `src/pages/` and translated routes in `src/pages/[lang]/` are thin wrappers around shared views (`src/views/`) and layouts that take a `locale` prop. The About page lives in the `pages` content collection (`src/content/pages/about.md`).
- **Adding a language**: add it to `src/i18n/locales.json` (label, langTag, hreflang, dateLocale, ogLocale, tocHeading, tocSummary, promptName) and to the `Locale` type in `src/i18n/config.ts`; the workflow generates its posts, pages and UI dictionary on the next run.
- **Scripts** (`scripts/i18n/`): `stale.mjs` lists pending work, `stamp.mjs` validates and stamps generated files, `render-prompt.mjs` + `translate-prompt.md` build the translation prompt.
- **Tests**: `npm run test:i18n` (unit tests of the scripts) and `npm run build && npm run test:dist` (built-site checks, including that every English route in `scripts/i18n/fixtures/en-routes.txt` still exists).
- **Internal links in English posts** must point to existing pages: `test:dist` checks every link of the built site.
- **Removing a post**: deleting or drafting a post removes its English URLs on purpose; list those routes in `scripts/i18n/fixtures/en-routes-retired.txt`, or `test:dist` (and the translation workflow) fails.
- **Formatting**: `src/content/blog/` is excluded from Prettier so it never rewrites published code samples.
- **Backfill / manual run**: Actions → "Translate and deploy to GitHub Pages" → Run workflow (`max_posts` per language per run, default 8).
- The "Current Published Posts" list above contains English titles only.

## Blog Post Creation Guidelines

### Example Templates
Use these files as templates when creating new blog posts:
- `src/content/blog/adding-new-post.md` - Shows proper frontmatter structure and markdown formatting, it also shows all the attributes of a post.
- `src/content/blog/las-format.md` - Example of a well-structured technical tutorial post

### Table of Contents
Simply add `## Table of Contents` anywhere in your markdown content to automatically generate a table of contents for that post.

### Date Requirements
When creating new blog posts, always use the current date in ISO 8601 format for the `pubDatetime` field in the frontmatter.

### Post Creation Workflow

**IMPORTANT**: When asked to create a new blog post, ALWAYS read the files `src/content/blog/adding-new-post.md` and `src/content/blog/las-format.md` first to understand the proper structure, frontmatter format, and content organization before creating any new post.

### Code Examples Must Work

Every code example in a post must run without errors when a reader copies it:
- Verify the APIs you use against the library's source code (clone its repository), not only its README.
- Define every name before it is used; python blocks are read as one script, in order.
- Run `python3 scripts/check-post-code.py src/content/blog/<slug>.md` (needs `pip install pyflakes pyyaml`) and fix the post until it prints `OK`. Mark intentional fragments with `<!-- code-check: skip -->` on the line before the block, sparingly.

After creating a new blog post, always ask if the "Current Published Posts" list in this CLAUDE.md file should be updated to include the new post title.