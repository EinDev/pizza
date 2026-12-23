package pizza.huelle;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.MutableContextWrapper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.IOException;

/**
 * Theke-Fenster: dieselbe Seite wie in der EXE ({@code site/js/theke}, hier unter {@code assets/theke}) in der WebView des Systems.
 * Die WebView gehört dem Prozess: Der Stand der Seite überlebt so eine neue Activity. Sie lädt nur die eigenen Anlagen.
 */
final class Theke implements Ansicht {
    private static final String BASIS = "https://theke.lokal/";

    @SuppressLint("StaticFieldLeak") // hält über den Wrapper nie eine alte Activity, siehe entferne()
    private static WebView seite;

    private final Huelle huelle;
    private final FrameLayout rahmen;

    Theke(Huelle h) {
        huelle = h;
        rahmen = new FrameLayout(h);
        try {
            if (seite == null) seite = erzeuge(h.getApplicationContext());
            ((MutableContextWrapper) seite.getContext()).setBaseContext(h);
            rahmen.addView(seite, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        } catch (RuntimeException e) {
            // WebView deaktiviert, wird gerade aktualisiert oder fehlt: Android wirft beim Anlegen
            TextView t = new TextView(h);
            t.setText(R.string.webview_fehlt);
            t.setTextColor(h.getColor(R.color.fehler));
            t.setPadding(48, 48, 48, 48);
            rahmen.addView(t);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private static WebView erzeuge(Context app) {
        WebView w = new WebView(new MutableContextWrapper(app));
        w.setBackgroundColor(app.getColor(R.color.flaeche));
        w.setDefaultFocusHighlightEnabled(false);
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setAllowFileAccess(false);
        w.getSettings().setAllowContentAccess(false);
        w.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void postMessage(String json) {
                vonSeite(json);
            }
        }, "ipc");
        w.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return anlage(app, r.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }

            /** Absturz oder Speichermangel im Prozess der WebView: Ohne {@code true} risse er die App wortlos mit. */
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v.getParent() instanceof ViewGroup) ((ViewGroup) v.getParent()).removeView(v);
                v.destroy();
                seite = null;
                verloren();
                return true;
            }
        });
        w.loadUrl(BASIS + "fenster.html");
        return w;
    }

    /** Antwort für jede Anfrage der Seite: eine der eigenen Dateien, sonst 404 – nichts geht ins Netz. */
    private static WebResourceResponse anlage(Context app, String url) {
        if (url.startsWith(BASIS)) {
            String name = url.substring(BASIS.length());
            String typ = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : null;
            if (typ != null && name.indexOf('/') < 0) {
                try {
                    return new WebResourceResponse(typ, "utf-8", app.getAssets().open("theke/" + name));
                } catch (IOException e) {
                    // fehlt: 404
                }
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public View sicht() {
        return rahmen;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.THEKE && seite != null) seite.evaluateJavascript(text, null);
    }

    @Override
    public void gezeigt(boolean an) {}

    @Override
    public boolean vollbild() {
        return false;
    }

    @Override
    public boolean zurueck() {
        return schliessen();
    }

    @Override
    public void entferne() {
        rahmen.removeAllViews();
        if (seite != null) ((MutableContextWrapper) seite.getContext()).setBaseContext(huelle.getApplicationContext());
    }

    // Eingänge in src/theke.rs
    private static native void vonSeite(String json);
    /** Die Seite ist weg (samt Stand): Das Programm kann nicht weiter. */
    private static native void verloren();
    /** {@code geschlossen} ans Programm; {@code false}: Es war kein Fenster offen. */
    private static native boolean schliessen();
}
