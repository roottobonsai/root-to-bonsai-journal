# Root to Bonsai – Tree Journal (v0.2)

A free, local-first Progressive Web App prototype. It stores tree profiles, photographs, measurements, work logs, propagation batches and planner tasks in the browser's IndexedDB database.

## What works
- Add, search and edit tree profiles
- Record measurements and retain dated measurement history
- Add photos (resized before local storage)
- Record pruning, wiring, repotting, treatments and other work
- Create seed batches and update germination counts
- Create and complete development tasks
- Local persistence and offline app shell after first load

## Important limitations
- Data is stored on the device/browser where it is entered. There is no cloud sync or multi-device backup yet.
- AI assessments are not connected yet.
- PWA installation requires HTTPS or localhost. Opening `index.html` directly as a file will not enable service-worker offline caching or installation.
- Browser storage can be cleared by the user or operating system. Export/backup is a future milestone. Do not use this prototype as the only copy of important records.
- This prototype is not yet a native Android APK.

## Run locally on Windows
1. Install Google Chrome and Visual Studio Code.
2. Extract this ZIP to a folder, for example `C:\RootToBonsai`.
3. Open Visual Studio Code → File → Open Folder → select `RootToBonsai`.
4. In VS Code, open Extensions (Ctrl+Shift+X), search for **Live Server** by Ritwick Dey and install it.
5. Right-click `index.html` → **Open with Live Server**.
6. Chrome should open an address similar to `http://127.0.0.1:5500`. Keep the Live Server running while testing on your computer.

## Install on Android for testing
A PWA must be served from HTTPS (or localhost). The easiest free route for a phone test is to deploy the folder to a free static host that provides HTTPS, such as GitHub Pages:
1. Create a GitHub account and a new public repository (do not put private tree photos or personal records in the code repository).
2. Upload the project files and folders to the repository.
3. In repository Settings → Pages, choose Deploy from a branch, select `main` and `/ (root)`, and save.
4. Wait for the Pages URL to become available.
5. Open that HTTPS URL in Chrome on your Android phone.
6. Chrome menu (⋮) → **Install app** or **Add to Home screen**.

For a private app with real personal tree data, we should add authentication and secure cloud sync before sharing it with other users. The static app code can be public while the locally stored tree records remain in the phone's browser storage, but never commit user photos or database exports to GitHub.

## First test checklist
- Add a tree and close/reopen the app; confirm it remains.
- Add a measurement and check the dated history.
- Add a photo and check the profile.
- Add a work log.
- Create a seed batch and update germination.
- Create a planner task and mark it complete.
- Load once online, then switch to airplane mode and reopen the app.

## Next development milestones
1. Add export/import backup and restore.
2. Add proper edit/delete safeguards and data migration.
3. Add reliable cloud sync with conflict handling.
4. Add account authentication and private/public tree sharing.
5. Add AI beginner development advisor.


## Version 0.2.2 — Backup
Use the **Backup** button in the app header to download a JSON backup of your tree profiles,
photographs, propagation batches and planner tasks. Keep this file somewhere safe. The backup
is not uploaded automatically and should not be committed to the public GitHub repository.


## v0.4 automatic sync notes
- Local IndexedDB remains the immediate save location and works offline.
- Signed-in devices automatically check and sync the complete journal snapshot, including embedded tree photos.
- Sync uses a cloud timestamp check and refuses to overwrite a cloud version changed by another device since this device last synced.
- If a conflict is detected, the app displays a warning and requires the user to review the cloud version. It does not silently merge records.
- This is a guarded single-user multi-device snapshot sync, not a field-level merge engine. Avoid editing the same journal simultaneously on two devices.
- Keep using the downloaded JSON export as an independent backup.


## Automatic cloud sync v0.4

See `AUTOSYNC_V0.4_INSTRUCTIONS.txt` for deployment and testing. This release uses guarded whole-journal snapshots with conflict detection; it is not yet a per-record merge engine. Keep downloaded JSON backups.
