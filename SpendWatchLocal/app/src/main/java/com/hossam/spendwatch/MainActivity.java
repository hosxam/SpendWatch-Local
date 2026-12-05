package com.hossam.spendwatch;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Thin shell around the SpendWatch web interface.
 *
 * The interface is loaded from the project's own GitHub page (and kept for
 * offline use by the page's service worker), so interface updates arrive
 * without reinstalling. All financial data stays in this app's private SQLite
 * database: the page reads and writes it only through {@link Bridge}, and the
 * WebView is locked to the single app address.
 */
public class MainActivity extends Activity {

    /** The only address this app will ever load. */
    static final String APP_URL = "https://hosxam.github.io/SpendWatch-Local/";

    private static final int EXPORT_BACKUP_REQUEST = 8051;
    private static final int IMPORT_BACKUP_REQUEST = 8052;
    private static final int EXPORT_EXCEL_REQUEST = 8053;
    private static final int CONTINUOUS_EXCEL_REQUEST = 8054;
    private static final int PERMISSION_REQUEST = 4101;

    private SpendDatabase database;
    private WebView webView;
    private LinearLayout offlinePanel;
    private volatile boolean pageTrusted = false;
    private boolean mainFrameFailed = false;
    private boolean receiverRegistered = false;

    private final BroadcastReceiver transactionReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            notifyPage("changed", null);
        }
    };

    static boolean isAppUrl(String url) {
        return url != null && url.startsWith(APP_URL);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        database = SpendDatabase.getInstance(this);
        NotificationHelper.ensureChannels(this);
        MonthlySummaryReceiver.scheduleNext(this);
        OneTimeReminderReceiver.scheduleAll(this);
        requestRequiredPermissionsIfNeeded();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(6, 10, 19));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(6, 10, 19));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.addJavascriptInterface(new Bridge(), "SpendWatchNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Anything other than the app's own address is refused outright.
                return !isAppUrl(request.getUrl().toString());
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageTrusted = isAppUrl(url);
                mainFrameFailed = false;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                pageTrusted = isAppUrl(url);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!mainFrameFailed && isAppUrl(url)) showOffline(false);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                    WebResourceError error) {
                if (request.isForMainFrame()) {
                    mainFrameFailed = true;
                    showOffline(true);
                }
            }
        });
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        offlinePanel = buildOfflinePanel();
        offlinePanel.setVisibility(View.GONE);
        root.addView(offlinePanel, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        getWindow().setStatusBarColor(Color.rgb(6, 10, 19));
        getWindow().setNavigationBarColor(Color.rgb(6, 10, 19));

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(APP_URL);
        }
    }

    /** Shown only when the interface has never been downloaded and there is no connection. */
    private LinearLayout buildOfflinePanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setBackgroundColor(Color.rgb(6, 10, 19));
        int pad = (int) (32 * getResources().getDisplayMetrics().density);
        panel.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Connect once to finish setting up");
        title.setTextColor(Color.rgb(238, 243, 251));
        title.setTextSize(22);
        title.setGravity(Gravity.CENTER);
        panel.addView(title);

        TextView body = new TextView(this);
        body.setText("SpendWatch needs the internet one time to download its screens. "
                + "After that it works offline. Your transactions are safe on this phone "
                + "and bank messages are still being recorded.");
        body.setTextColor(Color.rgb(167, 180, 202));
        body.setTextSize(15);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, pad / 2, 0, pad);
        panel.addView(body);

        Button retry = new Button(this);
        retry.setText("Try again");
        retry.setOnClickListener(v -> {
            showOffline(false);
            webView.loadUrl(APP_URL);
        });
        panel.addView(retry, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return panel;
    }

    private void showOffline(boolean show) {
        offlinePanel.setVisibility(show ? View.VISIBLE : View.GONE);
        webView.setVisibility(show ? View.INVISIBLE : View.VISIBLE);
    }

    /** Tells the page something changed on the phone side. */
    private void notifyPage(String type, String message) {
        runOnUiThread(() -> {
            if (webView == null || !pageTrusted) return;
            String detail = "{type:" + JSONObject.quote(type)
                    + (message == null ? "" : ",message:" + JSONObject.quote(message)) + "}";
            webView.evaluateJavascript(
                    "window.__spendwatchNative&&window.__spendwatchNative(" + detail + ")", null);
        });
    }

    private void afterDataChanged() {
        Context app = getApplicationContext();
        SpendWatchWidget.updateAll(app);
        OneTimeReminderReceiver.scheduleAll(app);
        ExcelHistory.schedule(app);
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
        // Pick up anything recorded while the app was in the background.
        notifyPage("changed", null);
        ExcelHistory.schedule(this);
        if (!receiverRegistered) {
            IntentFilter filter = new IntentFilter(SmsTransactionReceiver.ACTION_TRANSACTION_RECORDED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(transactionReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(transactionReceiver, filter);
            }
            receiverRegistered = true;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();
        if (receiverRegistered) {
            try { unregisterReceiver(transactionReceiver); } catch (Exception ignored) {}
            receiverRegistered = false;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("SpendWatchNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private void requestRequiredPermissionsIfNeeded() {
        List<String> required = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED)
            required.add(Manifest.permission.RECEIVE_SMS);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            required.add(Manifest.permission.POST_NOTIFICATIONS);
        if (!required.isEmpty()) requestPermissions(required.toArray(new String[0]), PERMISSION_REQUEST);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        notifyPage("info", null);
    }

    private boolean isSmsCaptureEnabled() {
        return Build.VERSION.SDK_INT < 23
                || checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean canPostNotifications() {
        return Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Opens this app's system settings page when Android will no longer show a permission prompt. */
    private void requestOrOpenSettings(String permission) {
        if (Build.VERSION.SDK_INT < 23) return;
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) return;
        boolean askedBefore = getPreferences(MODE_PRIVATE).getBoolean("asked_" + permission, false);
        if (askedBefore && !shouldShowRequestPermissionRationale(permission)) {
            startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null)));
        } else {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_" + permission, true).apply();
            requestPermissions(new String[]{permission}, PERMISSION_REQUEST);
        }
    }

    private void createExcel(boolean continuous) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        intent.putExtra(Intent.EXTRA_TITLE, continuous
                ? "SpendWatch-live-history.xlsx" : "SpendWatch-full-history.xlsx");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(intent, continuous ? CONTINUOUS_EXCEL_REQUEST : EXPORT_EXCEL_REQUEST);
    }

    private void startBackupExport() {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/zip");
        String stamp = new SimpleDateFormat("yyyy-MM-dd-HHmm", Locale.US).format(new Date());
        intent.putExtra(Intent.EXTRA_TITLE, "SpendWatch-backup-" + stamp + ".zip");
        startActivityForResult(intent, EXPORT_BACKUP_REQUEST);
    }

    private void startBackupImport() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES,
                new String[]{"application/zip", "application/x-zip-compressed", "application/octet-stream"});
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(intent, IMPORT_BACKUP_REQUEST);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        final Uri file = data.getData();
        final Context app = getApplicationContext();
        if (requestCode == EXPORT_EXCEL_REQUEST || requestCode == CONTINUOUS_EXCEL_REQUEST) {
            final boolean continuous = requestCode == CONTINUOUS_EXCEL_REQUEST;
            if (continuous) {
                try {
                    getContentResolver().takePersistableUriPermission(file,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (SecurityException e) {
                    notifyPage("toast", "That location cannot be kept updated. Choose another folder.");
                    return;
                }
            }
            new Thread(() -> {
                try {
                    ExcelHistory.export(app, file);
                    if (continuous) ExcelHistory.setContinuousDestination(app, file);
                    notifyPage("toast", continuous ? "Live Excel file is on." : "Excel file saved.");
                    notifyPage("info", null);
                } catch (Exception e) {
                    notifyPage("toast", "The Excel file could not be saved: " + reason(e));
                }
            }, "SpendWatchExcel").start();
        } else if (requestCode == EXPORT_BACKUP_REQUEST) {
            new Thread(() -> {
                try {
                    LocalBackupManager.exportBackup(app, file);
                    notifyPage("toast", "Backup saved. Keep it private: it is not encrypted.");
                } catch (Exception e) {
                    notifyPage("toast", "The backup could not be saved: " + reason(e));
                }
            }, "SpendWatchExport").start();
        } else if (requestCode == IMPORT_BACKUP_REQUEST) {
            new Thread(() -> {
                try {
                    LocalBackupManager.importBackup(app, file);
                    afterDataChanged();
                    notifyPage("changed", null);
                    notifyPage("toast", "Backup restored.");
                } catch (Exception e) {
                    notifyPage("toast", "Nothing was changed. The backup could not be restored: " + reason(e));
                }
            }, "SpendWatchImport").start();
        }
    }

    private static String reason(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    /**
     * The only doorway between the page and the phone. Every method refuses to
     * act unless the page on screen is the app's own address.
     */
    private final class Bridge {
        private boolean trusted() {
            return pageTrusted;
        }

        private String failure(Exception e) {
            try {
                return new JSONObject().put("ok", false).put("error", reason(e)).toString();
            } catch (Exception ignored) {
                return "{\"ok\":false,\"error\":\"Unexpected error\"}";
            }
        }

        @JavascriptInterface
        public String getState() {
            if (!trusted()) return "{\"ok\":false,\"error\":\"Not allowed\"}";
            try {
                return database.exportStateJson();
            } catch (Exception e) {
                return failure(e);
            }
        }

        @JavascriptInterface
        public String apply(String opsJson) {
            if (!trusted()) return "{\"ok\":false,\"error\":\"Not allowed\"}";
            try {
                long[] ids = database.applyBridgeOps(opsJson);
                JSONArray array = new JSONArray();
                for (long id : ids) array.put(id);
                afterDataChanged();
                return new JSONObject().put("ok", true).put("ids", array).toString();
            } catch (Exception e) {
                return failure(e);
            }
        }

        @JavascriptInterface
        public String info() {
            if (!trusted()) return "{}";
            try {
                String live = "off";
                if (ExcelHistory.isEnabled(MainActivity.this)) {
                    live = database.getSetting("excel_last_error", "").isEmpty() ? "on" : "error";
                }
                String versionName = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                return new JSONObject()
                        .put("versionName", versionName == null ? "" : versionName)
                        .put("smsEnabled", isSmsCaptureEnabled())
                        .put("notificationsEnabled", canPostNotifications())
                        .put("liveExcel", live)
                        .toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void requestSmsPermission() {
            if (trusted()) runOnUiThread(() -> requestOrOpenSettings(Manifest.permission.RECEIVE_SMS));
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (trusted() && Build.VERSION.SDK_INT >= 33)
                runOnUiThread(() -> requestOrOpenSettings(Manifest.permission.POST_NOTIFICATIONS));
        }

        @JavascriptInterface
        public void exportBackup() {
            if (trusted()) runOnUiThread(MainActivity.this::startBackupExport);
        }

        @JavascriptInterface
        public void importBackup() {
            if (trusted()) runOnUiThread(MainActivity.this::startBackupImport);
        }

        @JavascriptInterface
        public void exportExcel() {
            if (trusted()) runOnUiThread(() -> createExcel(false));
        }

        @JavascriptInterface
        public void chooseLiveExcel() {
            if (trusted()) runOnUiThread(() -> createExcel(true));
        }

        @JavascriptInterface
        public void stopLiveExcel() {
            if (!trusted()) return;
            ExcelHistory.setContinuousDestination(MainActivity.this, null);
            notifyPage("info", null);
        }

        @JavascriptInterface
        public void setChrome(String backgroundHex, boolean lightBackground) {
            if (!trusted()) return;
            int parsed;
            try {
                parsed = Color.parseColor(backgroundHex);
            } catch (Exception e) {
                return;
            }
            final int color = parsed;
            runOnUiThread(() -> {
                getWindow().setStatusBarColor(color);
                getWindow().setNavigationBarColor(color);
                if (Build.VERSION.SDK_INT >= 23) {
                    int flags = getWindow().getDecorView().getSystemUiVisibility();
                    int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                            | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
                    getWindow().getDecorView().setSystemUiVisibility(
                            lightBackground ? flags | light : flags & ~light);
                }
                if (webView != null) webView.setBackgroundColor(color);
            });
        }
    }
}
