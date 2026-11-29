# BoloHisab

BoloHisab is a voice-first, multilingual bookkeeping MVP for small Indian retail shops. It uses browser Speech Recognition and Speech Synthesis, deterministic transaction parsing, Express, SQLite, and a React/TypeScript interface. No paid API keys are required.

## Start with Docker

```sh
docker compose up --build
```

Open `http://localhost:3001`. SQLite data persists in the `bolohisab-data` Docker volume.

## Deploy to Vercel

Import the repository as one Vercel project using the repository root. The root `vercel.json` routes all requests through the Node 24 container, which serves the Vite frontend and Express API together. Add a `DATABASE_URL` environment variable containing your Neon Postgres connection string in the Vercel project settings, then redeploy. Keep the connection string private.

When `DATABASE_URL` is set, BoloHisab creates and uses its Postgres schema automatically. Without it, the app uses SQLite; on Vercel that database is stored under `/tmp`, which is temporary and is not durable production storage. The Docker setup uses SQLite in a persistent volume.

## Start locally

Use Node.js 24 (the SQLite native module must be built for the active Node runtime):

```sh
node --version
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:3001`
- Health: `http://localhost:3001/api/health`

Set `DATABASE_PATH` to choose another SQLite file.

## Features

- Gujarati, Hindi and English voice recognition and speech output
- Text fallback for unsupported or denied voice recognition
- Confirm-before-save transaction flow
- Cash, UPI, card, credit sales, repayments, expenses and purchases
- Customer ledgers and outstanding balances
- Dashboard, reports, transaction history, correction and reversal audit trails
- Natural-language account queries
- Onboarding and clearly labelled demo data
- Persistent SQLite storage
- PostgreSQL storage when `DATABASE_URL` is configured

## Demonstration

Open the app and choose **Open demo business** or start with the sample business. The demo opens in English by default; you can switch to Gujarati or Hindi from the language selector. The included data is explicitly marked as demo data and can be reset in Settings.

Example commands:

- `Today I made a cash sale of 1500 rupees`
- `I gave Ramesh 500 rupees worth of goods on credit`
- `Ramesh repaid 200 rupees`
- `How much does Ramesh owe me?`
- `How much did I sell today?`

## Voice limitations

Chrome-based browsers generally provide the best browser-native speech support. Firefox and some managed/browser environments may not expose `SpeechRecognition`. Gujarati and Hindi recognition depends on the browser and operating system. When unavailable, BoloHisab keeps every core function available through text entry.
