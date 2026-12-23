package pizza.huelle;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;

/**
 * Theke-Fenster: dieselbe Seite wie in der EXE ({@code site/js/theke}, hier unter {@code assets/theke}) in der WebView des Systems.
 * Die WebView gehört dem Prozess: Der Stand der Seite überlebt so eine neue Activity. Sie lädt nur die eigenen Anlagen.
 */
final class Theke implements Ansicht {
    private static final String BASIS = "https://theke.lokal/";
    /** Kommt die Bildschirmtastatur, wird die Seite niedriger: Das Feld, in das man tippt, bleibt im Bild. */
    private static final String FELD_ZEIGEN = "addEventListener('resize',function(){var e=document.activeElement;"
            + "if(e&&e.tagName==='INPUT')e.scrollIntoView({block:'nearest'})});";
    // Gründe für verloren(), wie in src/theke.rs
    private static final int FEHLT = 0, ABGESTUERZT = 1, BEENDET = 2;

    @SuppressLint("StaticFieldLeak") // hält über den Wrapper nie eine alte Activity, siehe entferne()
    private static WebView seite;
    /** Die Seite hat geladen und das erste Stück bekommen. */
    private static boolean geladen;
    /** Ein Stück ist in der WebView und noch nicht quittiert. */
    private static boolean unterwegs;

    private final Huelle huelle;
    private final FrameLayout rahmen;

    Theke(Huelle h) {
        huelle = h;
        rahmen = new FrameLayout(h);
        // Die Hülle hält die Ränder schon frei; neuere WebViews rechneten Leisten und Tastatur sonst noch einmal ab
        rahmen.setOnApplyWindowInsetsListener((v, i) -> verbraucht(i));
        try {
            if (seite == null) seite = erzeuge(h.getApplicationContext());
        } catch (RuntimeException | LinkageError e) {
            // WebView deaktiviert, wird gerade aktualisiert oder fehlt: Android wirft beim Anlegen
            Log.e("pizza", "WebView", e);
            verloren(FEHLT);
            return;
        }
        // Eine alte Activity, die noch nicht abgebaut ist, gibt sie ab
        if (seite.getParent() instanceof ViewGroup) ((ViewGroup) seite.getParent()).removeView(seite);
        ((MutableContextWrapper) seite.getContext()).setBaseContext(h);
        seite.setBackgroundColor(h.getColor(R.color.theke));
        // Schriftgröße des Systems; die WebView liest sie sonst nur beim Anlegen
        seite.getSettings().setTextZoom(Math.round(100 * h.getResources().getConfiguration().fontScale));
        seite.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onReceivedTitle(WebView v, String t) {
                titel(t);
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Protokoll.zeile("seite", m.messageLevel() + " " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return false;
            }
        });
        rahmen.addView(seite, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (geladen) {
            seite.evaluateJavascript(thema(), null);
            titel(seite.getTitle());
        }
        verbinde();
    }

    @SuppressWarnings("deprecation")
    private static WindowInsets verbraucht(WindowInsets i) {
        if (Build.VERSION.SDK_INT >= 30) return WindowInsets.CONSUMED;
        WindowInsets r = i.consumeSystemWindowInsets();
        return Build.VERSION.SDK_INT >= 28 ? r.consumeDisplayCutout() : r;
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private static WebView erzeuge(Context app) {
        WebView w = new WebView(new MutableContextWrapper(app));
        w.setDefaultFocusHighlightEnabled(false);
        w.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        // Nur die eigenen Anlagen: kein Netz, keine Dateien, keine Prüfung der Adresse bei Google
        s.setBlockNetworkLoads(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSafeBrowsingEnabled(false);
        // Mit zwei Fingern vergrößern, wie im Browser
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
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
                Protokoll.zeile("seite", "Prozess weg, abgestürzt: " + d.didCrash());
                if (v.getParent() instanceof ViewGroup) ((ViewGroup) v.getParent()).removeView(v);
                v.destroy();
                if (v == seite) {
                    seite = null;
                    verloren(d.didCrash() ? ABGESTUERZT : BEENDET);
                }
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

    /**
     * Schickt der Seite das nächste Stück; ihre Quittung holt das übernächste. Hängt nicht an der Ansicht: Die Quittung kann nach
     * einer neuen Activity kommen.
     */
    private static void pumpe() {
        if (unterwegs || seite == null || !hole()) return;
        String js = Kern.text();
        if (!geladen) js = thema() + FELD_ZEIGEN + js;
        geladen = true;
        unterwegs = true;
        seite.evaluateJavascript(js, x -> {
            unterwegs = false;
            pumpe();
        });
    }

    /** Hell/dunkel ausdrücklich: Ältere WebViews melden der Seite {@code prefers-color-scheme} nicht oder nur beim Anlegen. */
    private static String thema() {
        int nacht = seite.getContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return "document.documentElement.setAttribute('data-theme','" + (nacht == Configuration.UI_MODE_NIGHT_YES ? "dark" : "light") + "');";
    }

    /** Fenstertitel für die Übersicht der letzten Apps; ohne eigenen (die Seite nennt sich dann „Theke“) bleibt der Name der App. */
    private void titel(String t) {
        if (geladen && t != null && !t.equals("Theke")) huelle.titel(t);
    }

    @Override
    public View sicht() {
        return rahmen;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.THEKE) pumpe();
        else if (art == Nachricht.OEFFNE) oeffne(text);
    }

    /** Verweis (K-184): im Browser des Geräts, als eigene Aufgabe. Die Adresse hat Rust geprüft. */
    private void oeffne(String url) {
        try {
            huelle.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            // kein Browser auf dem Gerät oder vom Gerät verboten: wie am Rechner still
            Log.w("pizza", "Verweis", e);
        }
    }

    /** Hinter den Leisten geht die Farbe der Theke weiter. */
    @Override
    @SuppressWarnings("deprecation")
    public void gezeigt(boolean an) {
        ((View) rahmen.getParent()).setBackgroundColor(an ? huelle.getColor(R.color.theke) : 0);
        huelle.getWindow().setNavigationBarColor(huelle.getColor(an ? R.color.theke : R.color.flaeche));
        if (!an) verdeckt();
    }

    @Override
    public boolean vollbild() {
        return false;
    }

    @Override
    public boolean zurueck() {
        return schliessen();
    }

    @Override
    public void festhalten() {
        Protokoll.bild(huelle, null);
        if (seite != null && geladen) Protokoll.seite(seite);
    }

    @Override
    public void entferne() {
        // Hat eine neue Activity die Seite schon übernommen, gehört sie dieser
        if (seite == null || seite.getParent() != rahmen) return;
        rahmen.removeAllViews();
        seite.setWebChromeClient(null);
        ((MutableContextWrapper) seite.getContext()).setBaseContext(huelle.getApplicationContext());
    }

    // Eingänge in src/theke.rs
    /** Die WebView ist da: Das Programm darf starten bzw. offene Nachrichten kommen (noch einmal). */
    private static native void verbinde();
    /** Nächstes Stück JavaScript, abzuholen mit {@link Kern#text()}. */
    private static native boolean hole();
    private static native void vonSeite(String json);
    /** Die Seite ist weg (samt Stand) oder ließ sich gar nicht anlegen: Das Programm kann nicht weiter. */
    private static native void verloren(int grund);
    /** Die Theke ist nicht mehr zu sehen; ist ihr Fenster zu, räumt die Seite auf. */
    private static native void verdeckt();
    /** {@code geschlossen} ans Programm; {@code false}: Es war kein Fenster offen. */
    private static native boolean schliessen();
}
