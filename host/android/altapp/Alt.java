package pizza.altapp;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

/** Legt Daten so ab wie eine gewöhnliche WebView-App: SharedPreferences „fall“ und localStorage (test-geraet.js, K-190). */
public final class Alt extends Activity {
    @Override
    protected void onCreate(Bundle stand) {
        super.onCreate(stand);
        getSharedPreferences("fall", MODE_PRIVATE).edit().putString("doppelt", "aus den Einstellungen").putString("fall-1", "{\"betrag\":\"320.000,00\",\"text\":\"ä\\n🍕\"}")
                .putInt("zahl", 7).putString("leer", "").commit();
        WebView w = new WebView(this);
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setDomStorageEnabled(true);
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView v, String t) {
                if (t.equals("fertig")) setTitle(t);
            }
        });
        setContentView(w);
        w.loadDataWithBaseURL("https://appassets.androidplatform.net/assets/index.html", "<script>localStorage.setItem('doppelt','aus dem Web');"
                + "localStorage.setItem('chat-1','[\"Hallo\",{\"n\":1}]');document.title='fertig';document.write('gespeichert')</script>", "text/html", "utf-8", null);
    }
}
