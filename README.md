# Private Folder - Triple Security System (Android & iOS PWA)

Mobile-first offline web app (PWA) for **Android** and **iOS**, modeled after `Time.bat`.

## Security PINs (Exact Match to `Time.bat`)
- `121212` — **Normal Unlock**: Decrypts and opens the `Private` folder.
- `707070` — **Temporary Delete**: Moves the locked folder snapshot to the in-app **Recycle Bin** and creates a fresh empty `Private` folder.
- `909090` — **Permanent Delete**: Permanently wipes all contents of the `Private` folder and creates a fresh empty `Private` folder.

## Features
- Works offline on **Android (Chrome)** and **iPhone / iPad (Safari)** via **Add to Home Screen**.
- Stores files (photos, videos, audio, PDFs, documents) and private notes locally on the device in IndexedDB.
- Encrypts stored items with **AES-GCM (256-bit)** via Web Crypto when locked (active on `https://` or `localhost`, with graceful local fallback on plain `http://`).
- Includes an in-app **Recycle Bin** to inspect, restore, or permanently purge snapshots moved by `707070`.

## Running & Installing on Your Phone
1. **Recommended for Android & iOS ("Add to Home Screen" + AES-GCM + Offline):**
   Deploy this folder as a static site over **HTTPS** (e.g., GitHub Pages, Cloudflare Pages, or Netlify), then open the URL on your phone:
   - **Android Chrome:** Menu (`⋮`) → **Add to Home screen** / **Install app**
   - **iOS Safari:** Share (`□↑`) → **Add to Home Screen**

2. **Quick Local Test on Windows (same PC):**
   Run `powershell -ExecutionPolicy Bypass -File .\serve.ps1` and open `http://localhost:8080/`.
