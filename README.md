# DukaanSaathi AI

> **Speak Once. Update Everything.**

DukaanSaathi AI is an offline-ready, voice-first business assistant built for small kirana shops in India. Shopkeepers can manage sales, customer udhaar, printable bills, inventory, stock purchases, expenses, and financial reports using simple multilingual voice commands (English, Hindi, Telugu) or manual controls—with zero external API keys, zero login screens, and full local data persistence.

## Key Features

- **Home Dashboard**: Real-time summary of today's sales, cash received, udhaar given, total outstanding udhaar, product counts, low-stock alerts, recent confirmed transactions, quick actions, and a prominent microphone trigger.
- **Voice Assistant (Local Rule-Based Parser)**:
  - Supports browser Web Speech API (`en-IN`, `hi-IN`, `te-IN`) with graceful fallback to editable manual transcript entry and sample commands.
  - Parses sales (including split cash + udhaar), repayments, stock purchases, and expenses locally using deterministic rules—no external AI APIs.
  - Asks targeted clarification questions instead of inventing missing products or amounts.
  - Shows a complete **Transaction Review Screen** before saving atomically.
- **Sales & Printable Bills**: Searchable, date-filtered sales register, itemized invoice generation (`DukaanSaathi Demo Store`), invoice numbers, paid/credit breakdown, and print-ready receipt layout (`window.print()`).
- **Udhaar Ledger**: Customer directory sorted by highest outstanding balance, full customer transaction history, and confirmation-guarded repayment recording.
- **Inventory & Purchases**: Product stock tracking, purchase/selling prices, low-stock thresholds and alerts, negative-stock protection requiring explicit confirmation, and supplier restock logging.
- **Expenses & Reports**: Categorized expenses (`Rent`, `Electricity`, `Transport`, `Staff`, `Maintenance`, `Miscellaneous`) and daily/weekly/monthly reports with estimated net profit based on recorded purchase costs.
- **Ask My Shop**: Local rule-based natural language query tool that answers questions strictly from saved confirmed records.
- **Offline-Ready Persistence**: Automatically saves all confirmed records to browser `localStorage` (with `IndexedDB` mirror), includes duplicate-submission protection, and offers a confirmation-guarded **Reset Demo Data** option.

## Demo Command

Try this exact phrase in the **Voice Assistant** (or click **Try Demo Voice Command** on Home):

> `"Ramesh bought two rice bags for 1200 rupees. He paid 700 cash and will pay 500 tomorrow."`

It prepares:
- Sale total: `₹1,200`
- Cash received: `₹700`
- Customer credit (Udhaar): `₹500`
- Quantity: `2 Rice Bags` (inventory decreases from `18` to `16` bags)
- Printable invoice generated atomically upon confirmation.

## Quick Start with Docker (Recommended)

No `.env` file, API key, or database setup is required. Launch with a single command:

```bash
docker compose up --build
```

Then open [http://localhost:3000](http://localhost:3000) in your browser.

To stop:

```bash
docker compose down
```

## Local Development Setup

**Prerequisites:** Node.js 20+ and npm.

```bash
# 1. Install dependencies
npm install

# 2. Start development server on port 3000
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To create and preview a production build locally:

```bash
npm run build
npm start
```

## Public GitHub Submission Checklist

- `.gitignore` excludes `node_modules/`, `dist/`, `.env*`, and OS/editor artifacts.
- `Dockerfile` and `docker-compose.yml` build and serve the app on port `3000` with zero secrets.
- No external AI keys, passwords, or backend credentials are required.

## Known Limitations

- **Browser Speech Recognition**: Live microphone capture depends on the browser's Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), which works best in Chrome/Edge on Android and desktop; unsupported browsers gracefully fall back to manual transcript typing and sample buttons.
- **Rule-Based Multilingual Parsing**: Complex or unusual phrasing outside standard English, Hinglish/Hindi, and Tenglish/Telugu kirana patterns may require quick edits or clarifications on the Transaction Review screen.
- **Browser-Local Storage**: All business records live locally in the browser (`localStorage` + `IndexedDB`); clearing browser site data resets local records unless backed up.
