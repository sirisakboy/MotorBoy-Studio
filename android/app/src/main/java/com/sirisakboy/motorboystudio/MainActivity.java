package com.sirisakboy.motorboystudio;

import android.Manifest;
import android.app.Activity;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

public final class MainActivity extends Activity {
    private static final int FILE_PICKER_REQUEST = 4101;
    private static final int AUDIO_PERMISSION_REQUEST = 4102;
    private static final String APP_URL = BuildConfig.WEB_APP_URL;
    private static final String APP_HOST = Uri.parse(APP_URL).getHost();
    private static final int BACKGROUND = Color.rgb(9, 6, 13);
    private static final int ACCENT = Color.rgb(255, 79, 163);

    private FrameLayout root;
    private WebView mainWebView;
    private WebView popupWebView;
    private Dialog popupDialog;
    private ProgressBar loadProgress;
    private ValueCallback<Uri[]> filePathCallback;
    private PermissionRequest pendingAudioRequest;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(BACKGROUND);
        window.setNavigationBarColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(true);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        mainWebView = createWebView(false);
        root.addView(mainWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        loadProgress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        loadProgress.setMax(100);
        loadProgress.setProgressTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        loadProgress.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(ACCENT));
        loadProgress.setVisibility(View.GONE);
        FrameLayout.LayoutParams progressLayout = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
        );
        root.addView(loadProgress, progressLayout);
        setContentView(root);

        if (savedInstanceState == null || mainWebView.restoreState(savedInstanceState) == null) {
            mainWebView.loadUrl(APP_URL);
        }
    }

    private WebView createWebView(boolean popup) {
        WebView view = new WebView(this);
        view.setBackgroundColor(BACKGROUND);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setVerticalScrollBarEnabled(false);

        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookies.setAcceptThirdPartyCookies(view, false);
        }

        view.setWebViewClient(popup ? new PopupWebViewClient() : new MainWebViewClient());
        view.setWebChromeClient(new StudioWebChromeClient(popup));
        view.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                Uri uri = Uri.parse(url);
                if ("https".equalsIgnoreCase(uri.getScheme())) {
                    openExternal(uri);
                } else {
                    showToast("請用 HTTPS 連結下載ไฟล์");
                }
            }
        });
        return view;
    }

    private boolean routeNavigation(Uri uri, boolean popup) {
        if (uri == null) return true;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String host = uri.getHost();

        if (popup && "about".equals(scheme) && "blank".equalsIgnoreCase(uri.getSchemeSpecificPart())) {
            return false;
        }
        if ("https".equals(scheme) && (isAppHost(host) || (popup && isOAuthHost(host)))) {
            return false;
        }
        if ("https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
            openExternal(uri);
            return true;
        }
        return true;
    }

    private boolean isAppHost(String host) {
        return host != null && APP_HOST != null && APP_HOST.equalsIgnoreCase(host);
    }

    private boolean isOAuthHost(String host) {
        return isDomainOrSubdomain(host, "github.com")
                || isDomainOrSubdomain(host, "gitlab.com")
                || isDomainOrSubdomain(host, "google.com")
                || isDomainOrSubdomain(host, "googleapis.com")
                || (host != null && host.equalsIgnoreCase("gen-lang-client-0139984154.firebaseapp.com"));
    }

    private boolean isDomainOrSubdomain(String host, String domain) {
        if (host == null) return false;
        String normalized = host.toLowerCase(Locale.ROOT);
        return normalized.equals(domain) || normalized.endsWith("." + domain);
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            showToast("ไม่พบแอปสำหรับเปิดลิงก์นี้");
        }
    }

    private boolean showPopup(Message resultMessage) {
        if (!(resultMessage.obj instanceof WebView.WebViewTransport)) return false;

        final Dialog dialog = new Dialog(this);
        final WebView popup = createWebView(true);
        LinearLayout shell = new LinearLayout(this);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setBackgroundColor(BACKGROUND);

        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(16), 0, dp(12), 0);
        toolbar.setBackgroundColor(Color.rgb(18, 12, 24));

        TextView title = new TextView(this);
        title.setText("เข้าสู่ระบบ / หน้าต่างเว็บไซต์");
        title.setTextColor(Color.WHITE);
        title.setTextSize(14);
        title.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, dp(52), 1));

        TextView close = new TextView(this);
        close.setText("ปิด");
        close.setTextColor(ACCENT);
        close.setTextSize(14);
        close.setGravity(Gravity.CENTER);
        close.setPadding(dp(12), 0, dp(12), 0);
        close.setContentDescription("ปิดหน้าต่างเข้าสู่ระบบ");
        close.setOnClickListener(ignored -> dialog.dismiss());
        toolbar.addView(close, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(52)));

        shell.addView(toolbar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(52)
        ));
        shell.addView(popup, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        dialog.setContentView(shell);
        dialog.setCancelable(true);
        popupWebView = popup;
        popupDialog = dialog;
        dialog.setOnDismissListener(ignored -> {
            popup.stopLoading();
            popup.destroy();
            if (popupWebView == popup) popupWebView = null;
            if (popupDialog == dialog) popupDialog = null;
        });
        dialog.show();
        Window popupWindow = dialog.getWindow();
        if (popupWindow != null) {
            popupWindow.setBackgroundDrawable(new ColorDrawable(BACKGROUND));
            popupWindow.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            popupWindow.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }

        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMessage.obj;
        transport.setWebView(popup);
        resultMessage.sendToTarget();
        return true;
    }

    private void openFileChooser(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
        filePathCallback = callback;
        try {
            startActivityForResult(params.createIntent(), FILE_PICKER_REQUEST);
        } catch (ActivityNotFoundException error) {
            filePathCallback = null;
            callback.onReceiveValue(null);
            showToast("ไม่พบตัวเลือกไฟล์ในอุปกรณ์นี้");
        }
    }

    private void requestAudioPermission(PermissionRequest request) {
        String[] resources = request.getResources();
        boolean onlyAudio = resources.length == 1
                && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]);
        if (!onlyAudio || !isAppHost(request.getOrigin().getHost())) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            return;
        }
        if (pendingAudioRequest != null) pendingAudioRequest.deny();
        pendingAudioRequest = request;
        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, AUDIO_PERMISSION_REQUEST);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void showToast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (mainWebView != null) mainWebView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_PICKER_REQUEST) {
            if (filePathCallback != null) {
                Uri[] result = resultCode == RESULT_OK
                        ? WebChromeClient.FileChooserParams.parseResult(resultCode, data)
                        : null;
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == AUDIO_PERMISSION_REQUEST && pendingAudioRequest != null) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED
                    && isAppHost(pendingAudioRequest.getOrigin().getHost())) {
                pendingAudioRequest.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else {
                pendingAudioRequest.deny();
                showToast("ยังไม่ได้อนุญาตใช้ไมโครโฟน");
            }
            pendingAudioRequest = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (popupDialog != null && popupDialog.isShowing()) {
            if (popupWebView != null && popupWebView.canGoBack()) popupWebView.goBack();
            else popupDialog.dismiss();
            return;
        }
        if (mainWebView != null && mainWebView.canGoBack()) {
            mainWebView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (popupDialog != null && popupDialog.isShowing()) popupDialog.dismiss();
        if (mainWebView != null) {
            mainWebView.stopLoading();
            mainWebView.destroy();
            mainWebView = null;
        }
        super.onDestroy();
    }

    private class MainWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return routeNavigation(request.getUrl(), false);
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return routeNavigation(Uri.parse(url), false);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            showToast("เชื่อมต่อไม่ปลอดภัย จึงหยุดโหลดหน้านี้");
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showToast("โหลดเว็บไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่");
        }
    }

    private class PopupWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return routeNavigation(request.getUrl(), true);
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return routeNavigation(Uri.parse(url), true);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            showToast("เชื่อมต่อไม่ปลอดภัย จึงหยุดโหลดหน้านี้");
        }
    }

    private class StudioWebChromeClient extends WebChromeClient {
        private final boolean popup;

        StudioWebChromeClient(boolean popup) {
            this.popup = popup;
        }

        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            if (!popup && loadProgress != null) {
                loadProgress.setProgress(newProgress);
                loadProgress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            if (popup || !isUserGesture) return false;
            return showPopup(resultMsg);
        }

        @Override
        public void onCloseWindow(WebView window) {
            if (window == popupWebView && popupDialog != null && popupDialog.isShowing()) {
                popupDialog.dismiss();
            }
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback,
                                         FileChooserParams fileChooserParams) {
            openFileChooser(filePathCallback, fileChooserParams);
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> requestAudioPermission(request));
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingAudioRequest == request) pendingAudioRequest = null;
        }
    }
}
