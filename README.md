# Gemini Live Client (Vite + React)

A minimal client that requests an ephemeral token from the server and connects to the Gemini Live API over WebSocket for text-text chat.

## Scripts

- pnpm dev – run the dev server at http://localhost:5173
- pnpm build – build for production
- pnpm preview – preview the production build

Configure `VITE_SERVER_BASE` in a `.env` file if your server is not on `http://localhost:8000`.
