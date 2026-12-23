package pizza.huelle;

import android.content.Context;
import android.content.res.AssetManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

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
    /** So lange leert ein Durchgang das Postfach höchstens; ein Programm, das ununterbrochen schreibt, hielte sonst die App an. */
    private static final long HOECHSTENS_MS = 8;
    private static Huelle huelle;

    private static String lade() {
        try {
            System.loadLibrary("pizza_host");
            return null;
        } catch (UnsatisfiedLinkError e) {
            return String.valueOf(e.getMessage());
        }
    }

    /**
     * Verbindet die Activity; der erste Aufruf im Prozess startet das Programm. {@code geoeffnet}: vom Nutzer, nicht von Android neu
     * aufgebaut. {@code true}: Der Lauf ist schon zu Ende, es braucht einen neuen ({@link Neustart}).
     */
    static boolean verbinde(Huelle h, boolean geoeffnet) {
        // Auch vor einem Neustart: Die alte Activity beendet sonst den Prozess, bevor er begonnen hat ({@link #trenne})
        huelle = h;
        Context app = h.getApplicationContext();
        return starte(app.getAssets(), app.getFilesDir().getPath(), Protokoll.ordner(), geoeffnet);
    }

    /** {@code false}: Eine andere Activity hat schon übernommen (die App wurde gleich nach dem Verlassen wieder geöffnet). */
    static boolean trenne(Huelle h) {
        if (huelle != null && huelle != h) return false;
        huelle = null;
        return true;
    }

    static boolean verbunden(Huelle h) {
        return huelle == h;
    }

    /** Nur die verbundene Activity zählt: Eine alte meldet ihr {@code onStop} oft erst, wenn die neue schon zu sehen ist. */
    static void sichtbar(Huelle h, boolean an) {
        if (huelle != h) return;
        sichtbar(an);
        Klang.sichtbar(h, an);
    }

    /** Aus Rust, jeder Faden: Es liegt etwas im Postfach. */
    static void wecke() {
        HAUPT.post(LEEREN);
    }

    private static void leere() {
        long bis = SystemClock.uptimeMillis() + HOECHSTENS_MS;
        int art;
        // Ohne Activity bleibt alles liegen; die nächste holt es ab
        while (huelle != null && (art = naechste()) != 0) {
            huelle.nachricht(art, zahl(), text());
            if (SystemClock.uptimeMillis() >= bis) {
                wecke();
                return;
            }
        }
    }

    private static native boolean starte(AssetManager anlagen, String datenordner, String diagnose, boolean geoeffnet);
    private static native void sichtbar(boolean an);
    /** Antwort auf {@link Nachricht#ABLAGE} und {@link Nachricht#UEBERNAHME}. */
    static native void antwort(long nummer, String text);
    private static native int naechste();
    private static native long zahl();
    /** Text zur letzten Antwort ({@link #naechste()}, {@link Konsole}); gleich danach im selben Faden abholen. */
    static native String text();
}
