# RSMPS Android app (Trusted Web Activity)

A thin Android wrapper that opens the RSMPS web app (https://gustafmos.github.io/rsmps/) full screen inside the phone's Chrome.
Generated with Google's Bubblewrap (`@bubblewrap/core`); settings are in `twa-manifest.json`. Plain steps for the owner: `docs/ANDROID.md`.

Build (needs JDK 17 and the Android SDK; CI does this for you, see `.github/workflows/android.yml`):

    cd android
    ./gradlew bundleRelease                        # Google Play build (opens ?app=play)  -> app/build/outputs/bundle/release/*.aab
    ./gradlew assembleRelease -PappFlavour=apk     # sideloaded build (opens ?app=apk)    -> app/build/outputs/apk/release/*.apk

Version comes from `../package.json` (versionCode = major*10000 + minor*100 + patch). Signing happens only when
`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` are set; never commit a keystore.
`assetlinks.template.json` is the Digital Asset Links file that must be served at https://gustafmos.github.io/.well-known/assetlinks.json.
