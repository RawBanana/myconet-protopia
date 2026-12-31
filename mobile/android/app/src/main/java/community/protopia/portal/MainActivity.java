package community.protopia.portal;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.net.Uri;
import android.content.Intent;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Opened again from the list of recent apps: the notification or link it once started with is old news
        if (savedInstanceState != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            setIntent(new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN));
        }
        super.onCreate(savedInstanceState);

        // The kind of notification the phone's settings show; the portal's server sends to it (web/src/modules/chat/fcm.ts)
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("messages", getString(R.string.channel_messages), NotificationManager.IMPORTANCE_HIGH)
            );
        }

        if (getBridge() == null) return;
        getBridge().setWebViewClient(new PortalClient());

        // A web view does nothing with a file to download: hand it to the phone, with the person's own session
        getBridge()
            .getWebView()
            .setDownloadListener((url, agent, disposition, type, length) -> {
                if (!url.startsWith("https://")) return;
                String name = URLUtil.guessFileName(url, disposition, type);
                DownloadManager.Request file = new DownloadManager.Request(Uri.parse(url))
                    .setMimeType(type)
                    .setTitle(name)
                    .addRequestHeader("User-Agent", agent)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) file.addRequestHeader("Cookie", cookies);
                try {
                    file.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                    getSystemService(DownloadManager.class).enqueue(file);
                    Toast.makeText(this, getString(R.string.downloading, name), Toast.LENGTH_SHORT).show();
                } catch (RuntimeException e) {
                    Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
                }
            });
    }

    private class PortalClient extends BridgeWebViewClient {

        PortalClient() {
            super(MainActivity.this.getBridge());
        }

        /** An error page the portal itself sent ("One moment", "not found") is the portal's answer, not a lost connection */
        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {}

        /** The offline page is told which page it stands for */
        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            Uri page = request.getUrl();
            String path = page.getPath() == null || page.getPath().isEmpty() ? "/" : page.getPath();
            if (page.getQuery() != null) path += "?" + page.getQuery();
            view.loadUrl(getBridge().getErrorUrl() + "#" + Uri.encode(path));
        }

        /** Android took the page's memory back while the app was away: start it again instead of closing */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }
}
