package pizza.huelle;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.TreeMap;

/**
 * Liest die Daten einer früheren App dieses Namens (K-190): Texte aus ihren SharedPreferences und aus dem {@code localStorage} ihres
 * WebView-Ursprungs. Bei gleichem Schlüssel gelten die SharedPreferences. Ändert und löscht nichts; geschrieben wird in {@code src/uebernahme.rs}.
 */
final class Uebernahme {
    private static final long FRIST_MS = 10_000;
    private static final String SEITE = "<!doctype html><meta charset=utf-8><script>var e=[];for(var i=0;i<localStorage.length;i++){"
            + "var k=localStorage.key(i);e.push([k,localStorage.getItem(k)])}uebernahme.fertig(JSON.stringify(e))</script>";

    private final long nummer;
    private final Map<String, String> daten = new TreeMap<>();
    private WebView web;
    private boolean fertig;

    private Uebernahme(long n) {
        nummer = n;
    }

    /** UI-Faden; die Antwort kommt mit {@link Kern#antwort}. */
    static void starte(Context app, long nummer, String auftrag) {
        Uebernahme u = new Uebernahme(nummer);
        try {
            JSONObject a = new JSONObject(auftrag);
            String ursprung = a.optString("webspeicher"), datei = a.optString("einstellungen");
            if (!datei.isEmpty()) {
                for (Map.Entry<String, ?> e : app.getSharedPreferences(datei, Context.MODE_PRIVATE).getAll().entrySet()) {
                    if (e.getValue() instanceof String) u.daten.put(e.getKey(), (String) e.getValue());
                }
            }
            if (ursprung.isEmpty()) u.ende(null);
            else u.liesWeb(app, ursprung);
        } catch (JSONException | RuntimeException | LinkageError e) {
            u.ende(String.valueOf(e.getMessage()));
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void liesWeb(Context app, String ursprung) {
        Handler haupt = new Handler(Looper.getMainLooper());
        web = new WebView(app);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.getSettings().setAllowFileAccess(false);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void fertig(String json) {
                haupt.post(() -> dazu(json));
            }
        }, "uebernahme");
        web.setWebViewClient(new WebViewClient() {
            /** Die alte Adresse, aber nie das Netz: Es gibt nur diese eine Seite. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                boolean seite = r.isForMainFrame();
                return new WebResourceResponse("text/html", "utf-8", seite ? 200 : 404, seite ? "OK" : "Not Found", null,
                        new ByteArrayInputStream(seite ? SEITE.getBytes(StandardCharsets.UTF_8) : new byte[0]));
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                ende("Android System WebView ist abgestürzt");
                return true;
            }
        });
        haupt.postDelayed(() -> ende("Android System WebView antwortet nicht"), FRIST_MS);
        web.loadUrl(ursprung + "/pizza-uebernahme.html");
    }

    private void dazu(String json) {
        try {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) daten.putIfAbsent(a.getJSONArray(i).getString(0), a.getJSONArray(i).getString(1));
            ende(null);
        } catch (JSONException e) {
            ende(String.valueOf(e.getMessage()));
        }
    }

    private void ende(String fehler) {
        if (fertig) return;
        fertig = true;
        if (web != null) web.destroy();
        JSONArray a = new JSONArray();
        for (Map.Entry<String, String> e : daten.entrySet()) a.put(new JSONArray().put(e.getKey()).put(e.getValue()));
        if (fehler != null) Protokoll.zeile("uebernahme", fehler);
        Kern.antwort(nummer, (fehler == null ? "" : fehler.replace('\n', ' ')) + "\n" + a);
    }
}
