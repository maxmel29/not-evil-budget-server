package io.github.maxmel29.budget;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.json.JSONException;

/**
 * Shows the web files inside the app, with the data on this phone. Once connected to a server, it shows the page of
 * that server instead, which cannot reach the data on this phone.
 */
public class MainActivity extends Activity {
    /** Never leaves the phone. Web features such as modules need an https address. */
    private static final String HOST = "budget.invalid";

    private static final String SERVER = "server";

    private static final int SAVE_FILE = 1;
    private static final int OPEN_FILE = 2;
    private static final Map<String, String> TYPES =
            Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json",
                    "png", "image/png", "woff2", "font/woff2", "txt", "text/plain");

    private Storage storage;
    private WebView web;
    /** Such as http://192.168.1.20:8344, or null for the data on this phone. */
    private String server;
    private ValueCallback<Uri[]> fileChosen;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        storage = new Storage(this);
        server = getPreferences(MODE_PRIVATE).getString(SERVER, null);
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new NativeApp(), "nativeApp");
        if (server == null) web.addJavascriptInterface(new NativeStorage(), "nativeStorage");
        web.setWebViewClient(new AppFiles());
        web.setWebChromeClient(new FileChooser());

        FrameLayout frame = new FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((view, insets) -> keepClearOfBars(insets));
        setContentView(frame);
        if (server == null) showOwnPage("index.html");
        else showServer();
    }

    private void showOwnPage(String name) {
        web.loadUrl("https://" + HOST + "/" + name);
    }

    private void showServer() {
        inBackground(() -> isBudgetServer(server), ok -> {
            if (ok) web.loadUrl(server);
            else showOwnPage("offline.html");
        });
    }

    /** Only a server from version 1.1.0 has this file, and its page a way back to the data on this phone. */
    private static boolean isBudgetServer(String address) {
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL(address + "/js/connection.js").openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setInstanceFollowRedirects(false);
            try (InputStream in = connection.getInputStream()) {
                byte[] start = new byte[20000];
                int size = 0;
                for (int n; size < start.length && (n = in.read(start, size, start.length - size)) > 0; ) size += n;
                return connection.getResponseCode() == 200
                        && new String(start, 0, size, StandardCharsets.UTF_8).contains("nativeApp.disconnect");
            } finally {
                connection.disconnect();
            }
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    private void inBackground(BooleanSupplier work, Consumer<Boolean> then) {
        new Thread(() -> {
            boolean result = work.getAsBoolean();
            runOnUiThread(() -> {
                if (!isDestroyed()) then.accept(result);
            });
        }).start();
    }

    /** Starts again with a new web view, so no page keeps access to what belongs to the other one. */
    private void switchTo(String address) {
        getPreferences(MODE_PRIVATE).edit().putString(SERVER, address).commit();
        recreate();
    }

    private WindowInsets keepClearOfBars(WindowInsets insets) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return insets;
        int all = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime();
        Insets edge = insets.getInsets(all);
        ((FrameLayout) web.getParent()).setPadding(edge.left, edge.top, edge.right, edge.bottom);
        return WindowInsets.CONSUMED;
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        storage.close();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        Uri file = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == SAVE_FILE) {
            fileSaved(file != null && write(file));
        } else if (request == OPEN_FILE && fileChosen != null) {
            fileChosen.onReceiveValue(file == null ? null : new Uri[] {file});
            fileChosen = null;
        }
    }

    /** The content waits here while the file dialog is open. The system may stop the app in that time. */
    private File waiting() {
        return new File(getCacheDir(), "waiting");
    }

    private boolean write(Uri file) {
        try (OutputStream out = getContentResolver().openOutputStream(file, "wt")) {
            Files.copy(waiting().toPath(), out);
            return true;
        } catch (IOException | RuntimeException e) {
            // An empty or half file must not look like a backup.
            try {
                DocumentsContract.deleteDocument(getContentResolver(), file);
            } catch (IOException | RuntimeException ignored) {
                // The page still says that nothing was saved.
            }
            return false;
        }
    }

    private void fileSaved(boolean ok) {
        waiting().delete();
        web.evaluateJavascript("window.fileSaved?.(" + ok + ")", null);
    }

    /** The data on this phone, only for the app's own page. An exception here also becomes one there. */
    private class NativeStorage {
        @JavascriptInterface
        public String read() {
            return storage.read();
        }

        @JavascriptInterface
        public void write(String changes) throws JSONException {
            storage.write(changes);
        }

        @JavascriptInterface
        public void clear() {
            storage.clear();
        }
    }

    /** For the app's own page and the page of the server. */
    private class NativeApp {
        @JavascriptInterface
        public String server() {
            return server;
        }

        @JavascriptInterface
        public void connect(String address) {
            if (server != null) return;
            inBackground(() -> isBudgetServer(address), ok -> {
                if (ok) switchTo(address);
                else web.evaluateJavascript("window.connectFailed?.()", null);
            });
        }

        @JavascriptInterface
        public void disconnect() {
            runOnUiThread(() -> switchTo(null));
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(MainActivity.this::recreate);
        }

        @JavascriptInterface
        public void saveFile(String name, String type, String content) throws IOException {
            Files.write(waiting().toPath(), content.getBytes(StandardCharsets.UTF_8));
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(type)
                        .putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(intent, SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    fileSaved(false);
                }
            });
        }
    }

    private class FileChooser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileChosen != null) fileChosen.onReceiveValue(null);
            fileChosen = callback;
            // Many file apps do not know the type of a backup file, so all files can be chosen.
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try {
                startActivityForResult(intent, OPEN_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                fileChosen = null;
                return false;
            }
        }
    }

    private class AppFiles extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            boolean own = HOST.equals(url.getHost());
            if (!own && server != null) return null;
            if (own) {
                String path = url.getPath().substring(1);
                String type = TYPES.get(path.substring(path.lastIndexOf('.') + 1));
                try {
                    return new WebResourceResponse(type, "utf-8", getAssets().open(path));
                } catch (IOException e) {
                    // Falls through to "not found".
                }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (server != null && request.isForMainFrame()) showOwnPage("offline.html");
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String origin = url.getScheme() + "://" + url.getEncodedAuthority();
            if (origin.equals(server == null ? "https://" + HOST : server)) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, url));
            } catch (ActivityNotFoundException e) {
                // No browser on this phone.
            }
            return true;
        }
    }
}
