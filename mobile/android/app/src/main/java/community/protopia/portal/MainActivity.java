package community.protopia.portal;

import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // The kind of notification the phone's settings show; the portal's server sends to it (web/src/modules/chat/fcm.ts)
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("messages", getString(R.string.channel_messages), NotificationManager.IMPORTANCE_HIGH)
            );
        }

        // A web view does nothing with a file to download: hand it to the phone, with the person's own session
        if (getBridge() == null) return;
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
}
