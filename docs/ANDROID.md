# RSMPS on Android

The Android app is the normal RSMPS web app, opened full screen inside the phone's own Chrome (a "Trusted Web Activity"). So WebGPU, the camera, the microphone and the motion sensors work exactly as they do in Chrome on that phone, and a new version of the web app reaches the Android app by itself. The Android file only needs rebuilding when the app icon, name or version number changes.

There are two builds of the same app:

| Build | Opens | Where it goes | Support links |
| --- | --- | --- | --- |
| **Play** (`rsmps-<version>-play.aab`) | `https://gustafmos.github.io/rsmps/?app=play` | Google Play | **Hidden.** Google Play forbids links to outside payment or donation pages. |
| **APK** (`rsmps-<version>.apk`) | `https://gustafmos.github.io/rsmps/?app=apk` | GitHub Releases and itch.io (channel `android`) | Shown, like the web and desktop versions. |

Not on Android (they need the desktop app): ProRes and HAP video export through FFmpeg, COLMAP and Brush 3D model training, camera solving (Camera Tracker), live streaming. Those parts say so in plain words on the phone.

## How it gets built (nothing to do by hand)

When a new version is released on GitHub, the workflow **Build Android app** (`.github/workflows/android.yml`) runs by itself. It builds the Play bundle and the APK, signs both, attaches them to the GitHub release of that version, and sends the APK to itch.io (channel `android`) if `BUTLER_API_KEY` is set. You can also run it yourself: GitHub > Actions > Build Android app > Run workflow.

The version number comes from `package.json` (0.73.0 becomes version code 7300; the rule is major x 10000 + minor x 100 + patch).

## One-time setup

### 1. Make your signing key (once, on any computer with Java)

```
keytool -genkeypair -v -keystore rsmps.keystore -alias rsmps -keyalg RSA -keysize 4096 -validity 10000
```

It asks for a password (use the same one for the key) and some name fields (anything is fine). Keep `rsmps.keystore` and the password somewhere safe and **never put them in the repository**: if you lose them you cannot update the app under the same signing key. (With Google Play App Signing, Google can reset a lost *upload* key, so Play is forgiving, but the APK on GitHub is not.)

Turn the file into text for GitHub:

```
base64 -w0 rsmps.keystore > rsmps.keystore.b64      (Mac: base64 -i rsmps.keystore -o rsmps.keystore.b64)
```

On Windows (PowerShell, in the folder with the key):

```
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\rsmps.keystore")) | Set-Content rsmps.keystore.b64
```

`keytool` comes with Java. If Windows says it is not found, install Java (for example Eclipse Temurin 17) or use the copy inside Android Studio (`C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe`).

### 2. Add the secrets on GitHub

GitHub > the repository > Settings > Secrets and variables > Actions > New repository secret:

| Secret | What to put |
| --- | --- |
| `ANDROID_KEYSTORE_B64` | The whole text from `rsmps.keystore.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore password |
| `ANDROID_KEY_ALIAS` | `rsmps` (the alias you chose) |
| `ANDROID_KEY_PASSWORD` | The key password (the same as the keystore password if you pressed Enter) |
| `BUTLER_API_KEY` | Already there for the desktop upload; the same key is used for the APK. Optional. |

Without the first four secrets the workflow says "skipping" and builds nothing.

### 3. Make the first release files

Run **Build Android app** by hand (Actions > Run workflow), or wait for the next release. Download `rsmps-<version>-play.aab` and `rsmps-<version>.apk` from the release (or from the run's "Artifacts").

### 4. Upload the first bundle to Google Play by hand

1. Play Console > **Create app**: name *RSMPS*, language English, **App**, **Free**, accept the declarations.
2. Left menu **Test and release > Production** (or *Internal testing* first, which is quicker to try) > **Create new release**. When asked about Play App Signing, choose **Use Google-generated key** (the default).
3. Upload `rsmps-<version>-play.aab`. Release name and notes: copy the changelog entry.
4. Fill in the pages under **Dashboard > Set up your app** (see "Answers for Play's forms" below and the listing text at the end).
5. **Send for review.** The first review can take a few days.

### 5. Digital Asset Links (this removes the browser address bar)

Android only hides the browser bar if the website says the app is allowed to use it. Do this once, after the first upload:

1. Play Console > your app > **Test and release > App integrity > App signing** (Play app signing) > copy the **SHA-256 certificate fingerprint** of the *App signing key*.
2. Also get the fingerprint of your own key (used by the APK from GitHub/itch.io, and by the upload key): `keytool -list -v -keystore rsmps.keystore -alias rsmps` and copy the **SHA256** line.
3. Copy `android/assetlinks.template.json` and replace the two placeholders with those two fingerprints (keep the colons, e.g. `AB:CD:...`).
4. This file must be served at **https://gustafmos.github.io/.well-known/assetlinks.json**. That address belongs to your *user site repository* (the repository named exactly `gustafmos.github.io`, a different repository from rsmps). Create the file `.well-known/assetlinks.json` there; if the site uses Jekyll, also add a file named `.nojekyll` in the repository root so the dot-folder is published. A project site (`/rsmps/`) cannot serve it, it has to be the root of `gustafmos.github.io`.
5. Check: open that address in a browser, then install the app. No address bar at the top means it works. (Google's checker: https://developers.google.com/digital-asset-links/tools/generator)

Until this is done the app still works; it just shows a thin Chrome bar at the top.

## Answers for Play's forms

**Privacy policy URL:** `https://gustafmos.github.io/rsmps/privacy.html`

**App content**
- Ads: **No, my app does not contain ads.**
- App access: **All functionality is available without special access** (no login).
- Target audience: **18 and over** (simplest; it is a creative tool and not made for children).
- Content rating questionnaire: category *Utility, Productivity, Communication or Other*; answer **No** to violence, sexual content, language, drugs, gambling, user-to-user sharing or location sharing. The result should be *Everyone*.
- News app: No. Government app: No. Financial features: None. Health features: None.
- Data deletion: not applicable (no account).

**Data safety**
- Does your app collect or share any of the required user data types? **No.** (Everything happens on the device; nothing is sent to us or to a third party.)
- Is all of the user data collected by your app encrypted in transit? Not shown when nothing is collected. If it still asks: **Yes** (the app itself is only loaded over https).
- Account creation: **No account.**
- Optional model downloads from huggingface.co (the Neural cloth download from raw.githubusercontent.com is not currently used: Neural cloth is switched off) send no personal data and are triggered only by a button, so they do not count as collection.

**Store settings**
- Category: **Art & Design**. Tags: image editor, video editor, pixel art, design tools.
- Contact email: Play requires one that is shown publicly; use a mailbox you are happy to publish. Website: `https://github.com/GustafMos/rsmps`.
- Pricing: **Free**, no in-app purchases. Because the Play build has no donation links, nothing in it breaks Google's payments policy. (Play's own in-app purchase can be added later if you want Play-based support.)

**Graphics you need to make** (not generated by the build): app icon 512 x 512 (use `public/icons/icon-512.png`), feature graphic 1024 x 500, and at least 2 phone screenshots (take them on a phone).

## Play Store listing (ready to paste)

**App name:** RSMPS

**Short description (80 characters max):**
```
Node-based image, video and audio effects. Free, private, runs on your phone.
```

**Full description:**
```
RSMPS (RipScorpy Media Processing Suite) is a free node-based studio for pictures, video and sound that runs entirely on your device.

Connect nodes like building blocks: load a picture or a clip, add pixel-art conversion, palettes, dithering, glow, motion blur, color effects, masks, 3D shapes, synths and more, and watch the result update live. Export your work as images, video or audio.

What you can do
• Turn photos and video into pixel art with smart palettes and dithering
• Build looks with a visual node graph: no code needed
• Start from ready-made templates and one-tap setups
• Animate with time, motion and your phone's sensors
• Work with layers, masks, 3D shapes, text and audio together
• Save projects on your device and export when you are done

Private by design
• No account, no ads, no tracking
• Your pictures, videos and projects never leave your phone
• Works offline after the first start
• Camera, microphone and motion sensors are used only when you turn on a node that needs them

Free and open source. Needs a phone with a recent Chrome that supports WebGPU.

Some advanced add-ons (ProRes and HAP video export, 3D model training from scans, camera tracking from footage and live streaming) are only in the desktop app.
```

**Category:** Art & Design

## Sideloaded APK and itch.io

The APK from the GitHub release or the itch.io channel `android` installs like any APK ("install unknown apps" must be allowed for the browser or file manager that opened it). It uses the same signing key as your own key above, which is why that fingerprint also goes into `assetlinks.json`. Play will not update an APK installed this way and vice versa: uninstall one before installing the other.

## For developers

- Project: `android/` (generated with Bubblewrap; settings in `android/twa-manifest.json`; see `android/README.md`).
- Build locally (JDK 17 and the Android SDK): `cd android && ./gradlew bundleRelease` (Play) or `./gradlew assembleRelease -PappFlavour=apk`. Unsigned unless the `ANDROID_KEYSTORE_*` environment variables are set.
- The web app reads `?app=play` / `?app=apk` once (`src/io/android.ts`) and remembers it for the session. In the Play build `hideSupportLinks()` removes every support or donation entry.
- The web app is an installable PWA: `public/manifest.webmanifest`, icons in `public/icons/` (made by `node desktop/scripts/make-pwa-icons.mjs`), and `public/sw.js`, a small service worker that makes it open offline (network first for pages, saved copies of the hashed files). It is registered only in the production web build, never in dev or the desktop app, and never on the phone-link page.


## Plugin packs and the Play build

Paid plugin packs ask for a Gumroad licence key. In the Play build (`?app=play`) every Buy / Get it link to a shop is hidden, because Google Play does not allow links to outside payment pages; entering a key still works.
