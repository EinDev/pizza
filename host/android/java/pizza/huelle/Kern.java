package pizza.huelle;

import android.content.Context;
import android.content.res.AssetManager;
import android.os.Handler;
import android.os.Looper;

/**
 * Verbindung zu {@code libpizza_host.so}. Das Programm gehört dem Prozess; hier hängt nur die Activity, die gerade da ist.
 * Rust ruft einzig {@link #wecke()}; die Nachrichten holt der UI-Faden selbst ab.
 */
final class Kern {
    private Kern() {}

    /** Grund, falls die Bibliothek nicht lädt (Gerät mit fremdem Prozessor), sonst {@code null}. */
    static final String LADEFEHLER = lade();

    private static final Handler HAUPT = new Handler(Looper.getMainLooper());
    private static final Runnable LEEREN = Kern::leere;
    private static Huelle huelle;

    private static String lade() {
        try {
            System.loadLibrary("pizza_host");
            return null;
        } catch (UnsatisfiedLinkError e) {
            return String.valueOf(e.getMessage());
        }
    }

    /** Verbindet die Activity; der erste Aufruf im Prozess startet das Programm. */
    static void verbinde(Huelle h) {
        huelle = h;
        Context app = h.getApplicationContext();
        starte(app.getAssets(), app.getFilesDir().getPath());
    }

    static void trenne(Huelle h) {
        if (huelle == h) huelle = null;
    }

    /** Aus Rust, jeder Faden: Es liegt etwas im Postfach. */
    static void wecke() {
        HAUPT.post(LEEREN);
    }

    private static void leere() {
        int art;
        // Ohne Activity bleibt alles liegen; die nächste holt es ab
        while (huelle != null && (art = naechste()) != 0) huelle.nachricht(art, zahl(), text());
    }

    private static native void starte(AssetManager anlagen, String datenordner);
    static native void sichtbar(boolean an);
    private static native int naechste();
    private static native long zahl();
    /** Text zur letzten Antwort ({@link #naechste()}, {@link Konsole}); gleich danach im selben Faden abholen. */
    static native String text();
}
