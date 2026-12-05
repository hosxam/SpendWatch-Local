# SpendWatch Local (Android)

SpendWatch Local is a 100% on-device Android spending tracker. It listens for incoming bank and card transaction notifications, extracts outgoing expenses, saves them to a local SQLite database, and computes daily, weekly, and monthly totals.

## How it is built (version 5)
The app is a thin Android shell around the SpendWatch web interface in `/web`.

- **Capture stays native.** `SmsTransactionReceiver` reads incoming bank SMS, `BankTransactionParser` extracts the transaction, and `SpendDatabase` stores it in the app's private SQLite database, exactly as before.
- **The screens are the web app.** `MainActivity` shows `https://hosxam.github.io/SpendWatch-Local/` in a WebView. The page's service worker keeps it available offline, and new versions arrive without reinstalling.
- **Data never moves.** The page reads and writes the same SQLite database through a small bridge (`SpendDatabase.exportStateJson` / `applyBridgeOps`). Widget, reminders, monthly summary, Excel export and ZIP backup are unchanged native code.

## Privacy
- **Data stays on the phone.** Transactions, budgets and goals live only in the app's private database. There is no server, account or analytics.
- **INTERNET permission, one purpose.** It is used only to download the app's own interface from its GitHub page. The WebView refuses every other address.
- **The page cannot send data out.** Its Content-Security-Policy sets `connect-src 'none'`, which blocks fetch, XHR, WebSocket and beacons, and allows scripts, styles and fonts only from the app's own address.
- **CI enforces the permission list.** Release builds fail if any permission beyond INTERNET, POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED and RECEIVE_SMS appears.

## Building with Gradle
```bash
./gradlew assembleDebug
```
The generated APK will be in `app/build/outputs/apk/debug/app-debug.apk`.
