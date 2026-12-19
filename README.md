# Arbolito 2026

Interactive 3D Christmas tree snow globe built with **React**, **Three.js**, **TypeScript**, and **Cloudflare Workers**. Decorate a shared tree with friends, hang 3D Polaroid photos and custom 3D ornaments, and leave secret gifts that unlock on December 25.

<p align="center">
  <img src="docs/demo.gif" alt="Arbolito 2026 — Interactive 3D Christmas tree inside a snow globe" width="720" />
</p>

## Features

- **3D Snow Globe & Tree**: Interactive Three.js scene with animated snow, twinkling garlands, gift boxes, and smooth zoom into the globe.
- **Collaborative Trees**: Create a tree or join one with a shareable code so friends can decorate together.
- **Secret Gifts**: Leave encrypted gift messages under the tree that stay locked until December 25.
- **3D Polaroids**: Leaving a gift unlocks a 3D Polaroid photo you can hang directly on the tree.
- **Custom 3D Ornaments**: Search and place Sketchfab 3D models or generate 3D ornaments from 2D images via the Cloudflare Worker API.
- **Multi-language & Audio**: Supports 10 languages (`es`, `en`, `pt`, `fr`, `de`, `it`, `ja`, `ko`, `zh`, `tl`) and toggleable festive music.

## Getting Started

### Prerequisites

- Node.js 20+
- npm

### Run Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

### Optional: Cloudflare Worker Backend

Shared tree persistence, Sketchfab search, and 2D-to-3D ornament generation are handled by the Cloudflare Worker in [`worker/`](worker/).

1. Copy `.env.example` to `.env.local` and optionally set `VITE_ORNAMENTS_API_URL` if running the Worker on a separate origin.
2. Configure the R2 bucket (`ORNAMENTS_BUCKET`) in [`worker/wrangler.jsonc`](worker/wrangler.jsonc) and set any required Worker secrets with `wrangler secret put`:
   - `REPLICATE_ARBOLITO`
   - `REPLICATE_WEBHOOK_SECRET`
   - `SKETCHFAB_API_TOKEN`

## Project Structure

```text
src/
  App.tsx                 # Main app shell, modals, and tree state
  components/             # Customize panel, modals, and saved trees sidebar
  scene/                  # Three.js tree, snow globe, gifts, Polaroids, and custom ornaments
  locales/                # Translations (10 languages)
  giftCrypto.ts           # Client-side secret gift encryption
  ornamentApi.ts          # Worker API client
worker/
  index.js                # Cloudflare Worker (R2 tree storage, Sketchfab, 2D-to-3D)
  wrangler.jsonc          # Worker configuration
docs/
  demo.gif                # Live 3D tree demo recording
```
