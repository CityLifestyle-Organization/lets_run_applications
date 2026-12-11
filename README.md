# Lets Run Scanner (Android APK)

Gate scanner app for **Let's Run**. Based on the City Lifestyle scanner app, with these changes:

- **QR scan only** - the Face Scan tab and the whole face module (face-api, models) are removed.
- **No quantity question** - a Let's Run pass is for 1 person, so after scanning the app goes straight
  to "Entry allowed" (green) or an error popup. It never asks "How many guests?".
- **Let's Run branding** - app name "Lets Run Scanner", Let's Run launcher icon, splash screen, login/header logo,
  black + green theme.
- New Android package id `com.citylifestyle.letsrun`, so it installs **next to** the old City Lifestyle app.

## Backend
The app talks to the Lets Run backend (`/api/auth/login`, `/api/qr/check-in`). No backend change is needed.
The API address is in `.env`:

    VITE_API_BASE_URL=https://run-api.citylifestyleindia.com/api

Change it if your live Lets Run API address is different (it must end with `/api`, and must not be localhost).
The login user must be an admin, or a "checker" with the **QR Pass** permission.

## Build the APK
Needs Node 18+, Java 17+ and Android Studio (or the Android SDK).

    npm install
    npm run cap:sync          # builds the web app and copies it into android/
    npm run cap:open          # opens Android Studio

In Android Studio: **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
The file is created at `android/app/build/outputs/apk/debug/app-debug.apk`.

Command line instead of Android Studio (from the `android` folder):

    ./gradlew assembleDebug

Whenever you change `.env` or anything in `src/`, run `npm run cap:sync` again before building.

## Icon / logo files
- Launcher icon: `android/app/src/main/res/mipmap-*/` (background colour in `res/values/ic_launcher_background.xml`)
- Splash: `android/app/src/main/res/drawable*/splash.png`
- In-app logo: `src/assets/lets-run-white.png`
