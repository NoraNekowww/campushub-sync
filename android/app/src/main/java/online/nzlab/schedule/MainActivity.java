package online.nzlab.schedule;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import androidx.webkit.WebViewAssetLoader;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import android.util.Base64;
import org.json.JSONObject;

public class MainActivity extends AppCompatActivity {

    private static final String TAG = "CampusHub";
    private static final String APP_URL = "https://nzlab.online/schedule/";
    private static final String PREF_NAME = "campushub_auth";
    private static final String KEY_ADMIN_TOKEN = "admin_token";
    private static final String KEY_SESSION_TOKEN = "session_token";
    private static final String KEY_LAST_CACHE_CLEAR_VC = "last_cache_clear_vc";
    private static final Set<String> ALLOWED_STORE_KEYS = new HashSet<>(Arrays.asList(
            "events_cache",
            "glass_style",
            "sync_queue",
            "deleted_ids",
            "completed_overrides",
            "important_ids",
            "config_cache",
            "user_cache",
            "prefs"
    ));

    private WebView webView;
    private SwipeRefreshLayout swipeRefresh;
    private SharedPreferences prefs;
    private WebViewAssetLoader assetLoader;
    private ValueCallback<Uri[]> fileUploadCallback;
    private long lastBackPressMs = 0L;
    private final ExecutorService nativeHttpExecutor = Executors.newCachedThreadPool();
    private final ExecutorService nativeStoreDiskExecutor = Executors.newSingleThreadExecutor();
    private final ConcurrentHashMap<String, String> nativeStoreMemCache = new ConcurrentHashMap<>();
    private final Set<String> pendingDiskWriteKeys = ConcurrentHashMap.newKeySet();
    private File nativeStoreDir;
    private final ConcurrentHashMap<String, java.net.CookieManager> casCookieJars = new ConcurrentHashMap<>();
    private volatile int safeTopCss = 0;
    private volatile int safeBottomCss = 0;
    private volatile int safeLeftCss = 0;
    private volatile int safeRightCss = 0;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (fileUploadCallback == null) {
                    return;
                }
                Uri[] results = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    } else if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    }
                }
                fileUploadCallback.onReceiveValue(results);
                fileUploadCallback = null;
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 全面屏 Edge-to-Edge：透明状态栏与导航栏，允许绘制到挖孔区，背景铺满整块屏幕
        setupEdgeToEdge();

        setContentView(R.layout.activity_main);

        View rootContainer = findViewById(R.id.rootContainer);
        if (rootContainer != null) {
            ViewCompat.setOnApplyWindowInsetsListener(rootContainer, (v, windowInsets) -> {
                Insets sysBars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;

                safeTopCss = Math.max(0, (int) Math.ceil(sysBars.top / density));
                safeLeftCss = Math.max(0, (int) Math.ceil(sysBars.left / density));
                safeRightCss = Math.max(0, (int) Math.ceil(sysBars.right / density));
                if (ime.bottom > 0) {
                    // 软键盘弹起时由底部 padding 托起 WebView 防止遮挡输入框，同时清零 Web 安全底边距避免双重留白
                    safeBottomCss = 0;
                    v.setPadding(0, 0, 0, ime.bottom);
                } else {
                    safeBottomCss = Math.max(0, (int) Math.ceil(sysBars.bottom / density));
                    v.setPadding(0, 0, 0, 0);
                }
                pushSafeAreaInsetsToWebView();
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootContainer);
        }

        prefs = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        nativeStoreDir = new File(getFilesDir(), "campushub_store");
        if (!nativeStoreDir.exists()) {
            nativeStoreDir.mkdirs();
        }
        swipeRefresh = findViewById(R.id.swipeRefresh);
        webView = findViewById(R.id.webView);

        // 彻底根治登录态丢失：启用 CookieManager 并配置强持久化
        setupCookiePersistence();

        // 背景色设为透明，由 Manifest android:hardwareAccelerated="true" 统一硬件加速，避免冗余全屏 FBO 图层开销
        webView.setBackgroundColor(Color.TRANSPARENT);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        // 采用标准缓存策略（静态资源由本地 WebViewAssetLoader 闪存 0 延迟秒开，API 动态请求走网络并遵循 HTTP 缓存协议）
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // 仅在 App 升级（versionCode 变化）后清理一次 WebView HTTP 磁盘缓存，避免每次冷启动反复清空耗时
        int currentVc = getPackageVersionCodeSafe();
        if (prefs.getInt(KEY_LAST_CACHE_CLEAR_VC, -1) != currentVc) {
            webView.clearCache(true);
            prefs.edit().putInt(KEY_LAST_CACHE_CLEAR_VC, currentVc).apply();
        }
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        // 允许加载跨域网络图片和各种图床
        settings.setBlockNetworkImage(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setSupportZoom(false);
        settings.setDisplayZoomControls(false);
        settings.setUserAgentString(settings.getUserAgentString() + " CampusHubAndroid/1.0");

        // 注入原生桥接接口，用于本地凭据双重兜底
        // 允许 WebView 远程调试（Chrome inspect）
        WebView.setWebContentsDebuggingEnabled(true);
        webView.addJavascriptInterface(new AuthBridge(), "NativeAuthBridge");

        // 1. 构建 Google 官方推荐的本地离线资源拦截器 WebViewAssetLoader
        // 直接拦截真实域名 https://nzlab.online/schedule/，同源环境 Cookie/Session 100% 自动互通！
        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain("nzlab.online")
                .addPathHandler("/schedule/", new WebViewAssetLoader.PathHandler() {
                    @Override
                    public WebResourceResponse handle(String path) {
                        // 绝对不能拦截 API 请求，API 必须穿透给后端网络！
                        if (path != null && (path.startsWith("api/") || path.contains("/api/"))) {
                            return null;
                        }
                        try {
                            String assetPath = "web/" + (path.isEmpty() ? "index.html" : path);
                            if (path.isEmpty() || path.equals("index.html")) {
                                assetPath = "web/index.html";
                            }
                            String mime = assetPath.endsWith(".html") ? "text/html" :
                                         assetPath.endsWith(".js") ? "application/javascript" :
                                         assetPath.endsWith(".css") ? "text/css" :
                                         assetPath.endsWith(".png") ? "image/png" :
                                         (assetPath.endsWith(".jpg") || assetPath.endsWith(".jpeg")) ? "image/jpeg" :
                                         assetPath.endsWith(".svg") ? "image/svg+xml" :
                                         assetPath.endsWith(".webp") ? "image/webp" :
                                         assetPath.endsWith(".ico") ? "image/x-icon" :
                                         assetPath.endsWith(".json") || assetPath.endsWith(".webmanifest") ? "application/json" :
                                         "application/octet-stream";

                            InputStream is = getAssets().open(assetPath);
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Access-Control-Allow-Origin", "*");
                            headers.put("Cache-Control", "no-cache");
                            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, is);
                        } catch (Exception e) {
                            // 针对前端 SPA 路由跳转直接兜底本地 index.html
                            try {
                                InputStream is = getAssets().open("web/index.html");
                                Map<String, String> headers = new HashMap<>();
                                headers.put("Access-Control-Allow-Origin", "*");
                                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers, is);
                            } catch (Exception ex) {
                                return null;
                            }
                        }
                    }
                })
                .build();

        // 极速秒开架构：静态资源本地 0 延迟秒开拦截，API 走网络
        webView.setWebViewClient(new FastLocalWebViewClient());

        // 注入 WebChromeClient：优化渲染管道、控制台日志并支持点击 <input type="file"> 唤起原生文件管理器
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                    fileUploadCallback = null;
                }
                fileUploadCallback = filePathCallback;

                Intent intent = null;
                if (fileChooserParams != null) {
                    try {
                        intent = fileChooserParams.createIntent();
                    } catch (Exception ignored) {
                    }
                }
                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                try {
                    fileChooserLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    Log.e(TAG, "Failed to launch file chooser", e);
                    if (fileUploadCallback != null) {
                        fileUploadCallback.onReceiveValue(null);
                        fileUploadCallback = null;
                    }
                    return false;
                }
            }
        });

        // 进一步提速：允许后台线程优先渲染
        webView.getSettings().setRenderPriority(WebSettings.RenderPriority.HIGH);

        // 彻底取消上拉/下拉手势刷新，杜绝用户误触刷新拉取线上代码导致新老版本割裂
        swipeRefresh.setEnabled(false);
        swipeRefresh.setOnRefreshListener(() -> {
            swipeRefresh.setRefreshing(false);
        });

        // 监听系统后退手势：优先映射到关闭卡片/弹窗/搜索/设置等操作，仅无浮层时再按一次退出应用
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ try { return typeof window.__campushubHandleBack === 'function' ? Boolean(window.__campushubHandleBack()) : false; } catch(e) { return false; } })();",
                        value -> {
                            if ("true".equals(value)) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                                return;
                            }
                            long now = System.currentTimeMillis();
                            if (now - lastBackPressMs < 2000L) {
                                finish();
                            } else {
                                lastBackPressMs = now;
                                Toast.makeText(MainActivity.this, "再按一次退出应用", Toast.LENGTH_SHORT).show();
                            }
                        }
                );
            }
        });

        // 加载主应用（本地秒开拦截，0 网络等待）
        webView.loadUrl(APP_URL);
    }

    private void setupCookiePersistence() {
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);
        cookieManager.flush();
    }

    private void setupEdgeToEdge() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.clearFlags(
                WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                        | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        applySystemBarIconTheme(false);
    }

    private void applySystemBarIconTheme(boolean isDarkTheme) {
        Window window = getWindow();
        View decor = window.getDecorView();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDarkTheme);
            controller.setAppearanceLightNavigationBars(!isDarkTheme);
        }
    }

    private void pushSafeAreaInsetsToWebView() {
        if (webView == null) return;
        final int top = safeTopCss;
        final int bottom = safeBottomCss;
        final int left = safeLeftCss;
        final int right = safeRightCss;
        final String js = String.format(
                Locale.US,
                "(function(){try{var r=document.documentElement.style;" +
                        "r.setProperty('--safe-top','%dpx');" +
                        "r.setProperty('--safe-bottom','%dpx');" +
                        "r.setProperty('--safe-left','%dpx');" +
                        "r.setProperty('--safe-right','%dpx');" +
                        "window.dispatchEvent(new CustomEvent('campushub:safe-area-changed',{detail:{top:%d,bottom:%d,left:%d,right:%d}}));" +
                        "}catch(e){}})();",
                top, bottom, left, right, top, bottom, left, right
        );
        webView.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    /**
     * 极速启动客户端：
     * 静态前端代码（HTML, JS, CSS, 图标）直接从本地 assets/web/ 秒开读取，0 毫秒网络延迟！
     * 动态 API 请求（/schedule/api/*）正常穿透走网络。
     */
    private class FastLocalWebViewClient extends WebViewClient {

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            // 优先交给 Google 官方标准 WebViewAssetLoader 处理（完美解决 ES Module、CORS 与离线加载）
            if (assetLoader != null) {
                WebResourceResponse response = assetLoader.shouldInterceptRequest(request.getUrl());
                if (response != null) {
                    return response;
                }
            }
            // 关键：非本应用域名的外部网络资源（如外部图床图片、CDN、Unsplash），绝对不拦截，放行让浏览器网络层直接加载！
            String host = request.getUrl().getHost();
            if (host != null && !host.equals("nzlab.online")) {
                return null;
            }
            return handleIntercept(request.getUrl());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if (assetLoader != null) {
                WebResourceResponse response = assetLoader.shouldInterceptRequest(uri);
                if (response != null) {
                    return response;
                }
            }
            // 关键：非本应用域名的外部网络资源（如外部图床图片、CDN、Unsplash），绝对不拦截，放行让浏览器网络层直接加载！
            String host = uri.getHost();
            if (host != null && !host.equals("nzlab.online")) {
                return null;
            }
            return handleIntercept(uri);
        }

        private WebResourceResponse handleIntercept(Uri uri) {
            if (uri == null) return null;
            String path = uri.getPath();

            // 如果是 API 请求，绝对不拦截，放行给远程服务器网络！
            if (path != null && (path.contains("/api/") || path.startsWith("api/"))) {
                return null;
            }

            // 拦截静态资源，直接从本地 assets/web 闪存秒开
            if (path != null) {
                String subPath = null;
                if (path.startsWith("/schedule/")) {
                    subPath = path.substring("/schedule/".length());
                } else if (path.equals("/") || path.startsWith("/assets/") || path.startsWith("/icons/")) {
                    subPath = path.startsWith("/") ? path.substring(1) : path;
                }

                if (subPath != null) {
                    if (subPath.isEmpty() || subPath.equals("index.html")) {
                        return getAssetResponse("web/index.html", "text/html");
                    }
                    if (subPath.startsWith("assets/")) {
                        String mime = subPath.endsWith(".js") ? "application/javascript" :
                                     subPath.endsWith(".css") ? "text/css" : "application/octet-stream";
                        return getAssetResponse("web/" + subPath, mime);
                    }
                    if (subPath.startsWith("icons/")) {
                        return getAssetResponse("web/" + subPath, "image/png");
                    }
                    if (subPath.startsWith("wallpapers/")) {
                        return getAssetResponse("web/" + subPath, "image/jpeg");
                    }
                    if (subPath.equals("manifest.webmanifest")) {
                        return getAssetResponse("web/manifest.webmanifest", "application/manifest+json");
                    }
                    if (subPath.equals("widget.html")) {
                        return getAssetResponse("web/widget.html", "text/html");
                    }
                    if (subPath.startsWith("widgets/")) {
                        return getAssetResponse("web/" + subPath, "application/json");
                    }
                }
            }

            // 离线终极兜底：针对 html 页面导航请求，一律返回本地打包好的 index.html
            String pathStr = path != null ? path : "";
            if (pathStr.isEmpty() || pathStr.endsWith("/") || pathStr.endsWith(".html") || !pathStr.contains(".")) {
                return getAssetResponse("web/index.html", "text/html");
            }

            return null;
        }

        private WebResourceResponse getAssetResponse(String assetPath, String mimeType) {
            try {
                AssetManager am = getAssets();
                InputStream is = am.open(assetPath);
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(mimeType, "UTF-8", 200, "OK", headers, is);
            } catch (Exception e) {
                return null;
            }
        }

        @Override
        public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
            // 当处于断网/离线状态且主文档加载失败时，强制以本地 assets 闪存兜底渲染，杜绝白屏/恐龙页面
            if (failingUrl != null && !failingUrl.contains("/api/")) {
                view.loadUrl("file:///android_asset/web/index.html");
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            swipeRefresh.setRefreshing(false);

            // 强制将内存 Cookie 写入磁盘 SQLite 数据库，避免被系统清理
            CookieManager.getInstance().flush();

            // 双重保险：检查 SharedPreferences 中是否有备份 Token，自动注入还原
            String backupToken = prefs.getString(KEY_ADMIN_TOKEN, "");
            String backupSession = prefs.getString(KEY_SESSION_TOKEN, "");
            if (!backupToken.isEmpty() || !backupSession.isEmpty()) {
                String escapedAdmin = backupToken.replace("\\", "\\\\").replace("'", "\\'");
                String escapedSession = backupSession.replace("\\", "\\\\").replace("'", "\\'");
                String injectScript = "(function() {" +
                        "  try {" +
                        "    if ('" + escapedAdmin + "' && !localStorage.getItem('campushub.adminToken')) {" +
                        "      localStorage.setItem('campushub.adminToken', '" + escapedAdmin + "');" +
                        "    }" +
                        "    if ('" + escapedSession + "' && !localStorage.getItem('campushub.userSessionToken')) {" +
                        "      localStorage.setItem('campushub.userSessionToken', '" + escapedSession + "');" +
                        "    }" +
                        "  } catch(e) {}" +
                        "})();";
                view.evaluateJavascript(injectScript, null);
            }

            // 监听前端当前的 Token 与会话 Token 并备份到原生 SharedPreferences
            String backupScript = "(function() {" +
                    "  try {" +
                    "    var t = localStorage.getItem('campushub.adminToken') || '';" +
                    "    var s = localStorage.getItem('campushub.userSessionToken') || '';" +
                    "    if (window.NativeAuthBridge) {" +
                    "      if (window.NativeAuthBridge.syncAuthTokens) { window.NativeAuthBridge.syncAuthTokens(t, s); }" +
                    "      else if (window.NativeAuthBridge.syncToken) { window.NativeAuthBridge.syncToken(t); }" +
                    "    }" +
                    "  } catch(e) {}" +
                    "})();";
            view.evaluateJavascript(backupScript, null);
            pushSafeAreaInsetsToWebView();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            boolean didCrash = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null && detail.didCrash();
            Log.e(TAG, "WebView render process gone (didCrash=" + didCrash + "), reloading gracefully");
            if (view != null) {
                try {
                    view.reload();
                    return true;
                } catch (Exception e) {
                    Log.w(TAG, "WebView reload after render process gone failed, recreating activity", e);
                }
            }
            runOnUiThread(() -> recreate());
            return true;
        }
    }

    public class AuthBridge {
        private boolean isAllowedTjuHost(String urlStr) {
            try {
                String host = URI.create(urlStr).getHost();
                return host != null && (
                        host.equals("sso.tju.edu.cn")
                        || host.equals("classes.tju.edu.cn")
                        || host.equals("learning.twt.edu.cn")
                        || host.equals("api.twt.edu.cn")
                );
            } catch (Exception e) {
                return false;
            }
        }

        private byte[] readAllBytes(InputStream is) throws Exception {
            if (is == null) return new byte[0];
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }

        private void resolveNativeHttp(String reqId, JSONObject payload) {
            if (webView == null) return;
            String arg = JSONObject.quote(payload.toString());
            String idQuoted = JSONObject.quote(reqId);
            webView.post(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "window.__nativeHttpResolve && window.__nativeHttpResolve(" + idQuoted + ", " + arg + ");",
                            null
                    );
                }
            });
        }

        @JavascriptInterface
        public void nativeHttpClose(String sessionId) {
            if (sessionId != null) {
                casCookieJars.remove(sessionId);
            }
        }

        @JavascriptInterface
        public void nativeHttpRequest(String reqId, String sessionId, String method, String urlStr, String formBody, boolean followRedirects) {
            nativeHttpExecutor.execute(() -> {
                JSONObject res = new JSONObject();
                try {
                    if (!isAllowedTjuHost(urlStr)) {
                        res.put("ok", false);
                        res.put("error", "不允许的域名请求");
                        resolveNativeHttp(reqId, res);
                        return;
                    }
                    java.net.CookieManager jar = casCookieJars.computeIfAbsent(sessionId,
                            k -> new java.net.CookieManager(null, CookiePolicy.ACCEPT_ALL));

                    String curUrl = urlStr;
                    String curMethod = method != null ? method.toUpperCase() : "GET";
                    String curBody = formBody;
                    HttpURLConnection conn = null;
                    int status = 0;

                    for (int hop = 0; hop < 12; hop++) {
                        URL u = new URL(curUrl);
                        conn = (HttpURLConnection) u.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(12000);
                        conn.setReadTimeout(15000);
                        conn.setRequestMethod(curMethod);
                        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36");
                        conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");

                        Map<String, List<String>> cookieHeaders = jar.get(u.toURI(), new HashMap<>());
                        List<String> cookieList = cookieHeaders.get("Cookie");
                        if (cookieList != null && !cookieList.isEmpty()) {
                            conn.setRequestProperty("Cookie", String.join("; ", cookieList));
                        }

                        if ("POST".equals(curMethod) && curBody != null && !curBody.isEmpty()) {
                            conn.setDoOutput(true);
                            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                            byte[] outBytes = curBody.getBytes(StandardCharsets.UTF_8);
                            try (OutputStream os = conn.getOutputStream()) {
                                os.write(outBytes);
                            }
                        }

                        status = conn.getResponseCode();
                        jar.put(u.toURI(), conn.getHeaderFields());

                        String loc = conn.getHeaderField("Location");
                        if (followRedirects && (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) && loc != null && !loc.isEmpty()) {
                            URL nextUrl = new URL(u, loc);
                            if (!isAllowedTjuHost(nextUrl.toString())) break;
                            curUrl = nextUrl.toString();
                            curMethod = (status == 307 || status == 308) ? curMethod : "GET";
                            curBody = (status == 307 || status == 308) ? curBody : null;
                            conn.disconnect();
                            continue;
                        }
                        break;
                    }

                    InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    byte[] bytes = readAllBytes(stream);
                    res.put("ok", true);
                    res.put("status", status);
                    res.put("finalUrl", curUrl);
                    res.put("location", conn.getHeaderField("Location") != null ? conn.getHeaderField("Location") : "");
                    res.put("bodyBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                } catch (Exception e) {
                    try {
                        res.put("ok", false);
                        res.put("error", e.getClass().getSimpleName() + ": " + (e.getMessage() != null ? e.getMessage() : "网络异常"));
                    } catch (Exception ignored) {}
                }
                resolveNativeHttp(reqId, res);
            });
        }

        @JavascriptInterface
        public void nativeUploadOcr(String reqId, String urlStr, String imageBase64) {
            nativeHttpExecutor.execute(() -> {
                JSONObject res = new JSONObject();
                try {
                    if (!isAllowedTjuHost(urlStr)) {
                        res.put("ok", false);
                        res.put("error", "不允许的 OCR 地址");
                        resolveNativeHttp(reqId, res);
                        return;
                    }
                    String boundary = "----CampusHubBoundary" + System.currentTimeMillis();
                    byte[] imgBytes = Base64.decode(imageBase64, Base64.DEFAULT);
                    URL u = new URL(urlStr);
                    HttpURLConnection conn = (HttpURLConnection) u.openConnection();
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(12000);
                    conn.setRequestMethod("POST");
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                    try (OutputStream os = conn.getOutputStream()) {
                        String head = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"image\"; filename=\"123.png\"\r\nContent-Type: image/jpeg\r\n\r\n";
                        os.write(head.getBytes(StandardCharsets.UTF_8));
                        os.write(imgBytes);
                        os.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
                    }
                    int status = conn.getResponseCode();
                    byte[] bytes = readAllBytes(status >= 400 ? conn.getErrorStream() : conn.getInputStream());
                    res.put("ok", true);
                    res.put("status", status);
                    res.put("bodyBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                } catch (Exception e) {
                    try {
                        res.put("ok", false);
                        res.put("error", e.getMessage());
                    } catch (Exception ignored) {}
                }
                resolveNativeHttp(reqId, res);
            });
        }

        @JavascriptInterface
        public void syncToken(String token) {
            if (token != null && !token.isEmpty()) {
                prefs.edit().putString(KEY_ADMIN_TOKEN, token).apply();
                TodayWidgetProvider.requestRefresh(MainActivity.this);
            }
        }

        @JavascriptInterface
        public void syncAuthTokens(String adminToken, String sessionToken) {
            SharedPreferences.Editor ed = prefs.edit();
            boolean changed = false;
            if (adminToken != null && !adminToken.isEmpty()) {
                ed.putString(KEY_ADMIN_TOKEN, adminToken);
                changed = true;
            }
            if (sessionToken != null) {
                ed.putString(KEY_SESSION_TOKEN, sessionToken);
                changed = true;
            }
            if (changed) {
                ed.apply();
                TodayWidgetProvider.requestRefresh(MainActivity.this);
            }
        }

        @JavascriptInterface
        public String readNativeStore(String key) {
            if (key == null || !ALLOWED_STORE_KEYS.contains(key)) return "";
            String mem = nativeStoreMemCache.get(key);
            if (mem != null) return mem;
            try {
                File f = new File(nativeStoreDir, key + ".json");
                if (!f.exists() || !f.isFile()) return "";
                byte[] bytes;
                try (FileInputStream fis = new FileInputStream(f)) {
                    bytes = readAllBytes(fis);
                }
                String text = new String(bytes, StandardCharsets.UTF_8);
                nativeStoreMemCache.put(key, text);
                return text;
            } catch (Exception e) {
                Log.w(TAG, "readNativeStore failed for " + key, e);
                return "";
            }
        }

        @JavascriptInterface
        public boolean writeNativeStore(String key, String value) {
            if (key == null || !ALLOWED_STORE_KEYS.contains(key)) return false;
            final String safeVal = value != null ? value : "";
            nativeStoreMemCache.put(key, safeVal);
            if (pendingDiskWriteKeys.add(key)) {
                nativeStoreDiskExecutor.execute(() -> {
                    pendingDiskWriteKeys.remove(key);
                    String latest = nativeStoreMemCache.get(key);
                    if (latest != null) {
                        writeStoreFileAtomic(key, latest);
                    }
                });
            }
            return true;
        }

        @JavascriptInterface
        public void removeNativeStore(String key) {
            if (key == null || !ALLOWED_STORE_KEYS.contains(key)) return;
            nativeStoreMemCache.remove(key);
            nativeStoreDiskExecutor.execute(() -> {
                try {
                    File f = new File(nativeStoreDir, key + ".json");
                    if (f.exists()) f.delete();
                    File tmp = new File(nativeStoreDir, key + ".json.tmp");
                    if (tmp.exists()) tmp.delete();
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void clearNativeStore() {
            nativeStoreMemCache.clear();
            nativeStoreDiskExecutor.execute(() -> {
                try {
                    if (nativeStoreDir != null && nativeStoreDir.exists()) {
                        File[] files = nativeStoreDir.listFiles();
                        if (files != null) {
                            for (File f : files) {
                                f.delete();
                            }
                        }
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getSafeAreaInsets() {
            return String.format(
                    Locale.US,
                    "{\"top\":%d,\"bottom\":%d,\"left\":%d,\"right\":%d}",
                    safeTopCss, safeBottomCss, safeLeftCss, safeRightCss
            );
        }

        @JavascriptInterface
        public void setSystemBarTheme(boolean isDark) {
            runOnUiThread(() -> applySystemBarIconTheme(isDark));
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "2.8.0";
            }
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                } else {
                    return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
                }
            } catch (Exception e) {
                return 1;
            }
        }

        /**
         * 原生应用内直接下载 APK 并通过系统 Intent 触发升级安装
         */
        @JavascriptInterface
        public void downloadAndInstallApk(String url) {
            if (url == null || url.trim().isEmpty()) return;
            runOnUiThread(() -> {
                try {
                    Toast.makeText(MainActivity.this, "开始在后台下载最新安装包...", Toast.LENGTH_SHORT).show();
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm == null) {
                        Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        startActivity(browserIntent);
                        return;
                    }

                    Uri downloadUri = Uri.parse(url);
                    DownloadManager.Request request = new DownloadManager.Request(downloadUri);
                    request.setTitle("CampusHub 更新下载");
                    request.setDescription("正在下载最新版 CampusHub.apk...");
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    request.setMimeType("application/vnd.android.package-archive");
                    request.setDestinationInExternalFilesDir(MainActivity.this, Environment.DIRECTORY_DOWNLOADS, "CampusHub.apk");

                    long downloadId = dm.enqueue(request);

                    BroadcastReceiver receiver = new BroadcastReceiver() {
                        @Override
                        public void onReceive(Context context, Intent intent) {
                            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                            if (id == downloadId) {
                                try {
                                    unregisterReceiver(this);
                                } catch (Exception ignored) {}

                                File apkFile = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "CampusHub.apk");
                                if (apkFile.exists()) {
                                    installApk(apkFile);
                                } else {
                                    Toast.makeText(MainActivity.this, "下载完成，请在通知栏或下载管理中打开安装", Toast.LENGTH_LONG).show();
                                }
                            }
                        }
                    };

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        registerReceiver(receiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), Context.RECEIVER_NOT_EXPORTED);
                    } else {
                        registerReceiver(receiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE));
                    }
                } catch (Exception e) {
                    Log.e(TAG, "下载安装 APK 失败，降级为系统外部跳转", e);
                    try {
                        Intent browserIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        startActivity(browserIntent);
                    } catch (Exception ex) {
                        Toast.makeText(MainActivity.this, "下载失败，请手动访问发布页面", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }
    }

    private void installApk(File apkFile) {
        try {
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            Uri apkUri;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                apkUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apkFile);
            } else {
                apkUri = Uri.fromFile(apkFile);
            }
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            startActivity(installIntent);
        } catch (Exception e) {
            Log.e(TAG, "调用系统安装器失败", e);
            Toast.makeText(this, "调起系统安装器失败，请前往下载目录点击安装", Toast.LENGTH_LONG).show();
        }
    }

    private int getPackageVersionCodeSafe() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            } else {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            }
        } catch (Exception e) {
            return 1;
        }
    }

    private void writeStoreFileAtomic(String key, String content) {
        if (nativeStoreDir == null || key == null) return;
        File target = new File(nativeStoreDir, key + ".json");
        File tmp = new File(nativeStoreDir, key + ".json.tmp");
        try {
            byte[] data = content.getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
                fos.write(data);
                fos.flush();
                fos.getFD().sync();
            }
            if (!tmp.renameTo(target)) {
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.write(data);
                    fos.flush();
                    fos.getFD().sync();
                }
                tmp.delete();
            }
        } catch (Exception e) {
            Log.w(TAG, "writeStoreFileAtomic failed for " + key, e);
        }
    }

    private void flushNativeStoreBlocking() {
        try {
            Future<?> barrier = nativeStoreDiskExecutor.submit(() -> {});
            barrier.get(800, TimeUnit.MILLISECONDS);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onPause() {
        super.onPause();
        // 退出或切后台时，强制将 Cookie 与本地原子存储写入磁盘，防止强杀丢失
        CookieManager.getInstance().flush();
        flushNativeStoreBlocking();
        if (webView != null) {
            webView.onPause();
        }
        TodayWidgetProvider.requestRefresh(this);
    }

    @Override
    protected void onStop() {
        super.onStop();
        CookieManager.getInstance().flush();
        flushNativeStoreBlocking();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("window.dispatchEvent(new Event('campushub-resume'))", null);
        }
    }

    @Override
    protected void onDestroy() {
        CookieManager.getInstance().flush();
        flushNativeStoreBlocking();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
