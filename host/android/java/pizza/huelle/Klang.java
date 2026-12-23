package pizza.huelle;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;

/**
 * Tonfokus: Solange das Programm Klänge spielt und die App zu sehen ist, hat sie das Wort – andere Musik hält an und geht danach
 * weiter. Gehört dem Prozess wie das Programm, nicht der Activity. Alles im UI-Faden; den Ton selbst macht Rust.
 */
final class Klang {
    private Klang() {}

    /** Wie {@code klang::pegel} in Rust. */
    private static final int STUMM = 0, LEISE = 1, VOLL = 2;

    private static boolean klingt, sichtbar, abgelehnt;
    /** Läuft gerade eine Anforderung, sonst {@code null}. */
    private static AudioFocusRequest anfrage;

    /** {@link Nachricht#TON}: 1 = das Programm hat seinen ersten Klang gespielt, 0 = es ist zu Ende. */
    static void nachricht(Context c, long zahl) {
        klingt = zahl != 0;
        pruefe(c);
    }

    static void sichtbar(Context c, boolean an) {
        sichtbar = an;
        pruefe(c);
    }

    /**
     * Das Fenster hat den Fokus bekommen: noch einmal fragen, falls Android abgelehnt hat (ab Android 15 bekommt ihn nur die
     * vorderste App, etwa bei geteiltem Bildschirm). Ein später verlorener Fokus zählt nicht: Den hat der Nutzer vergeben.
     */
    static void vorn(Context c) {
        if (abgelehnt && anfrage != null) frage(c);
    }

    private static void pruefe(Context c) {
        boolean soll = klingt && sichtbar;
        if (soll == (anfrage != null)) return;
        if (soll) {
            anfrage = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setAcceptsDelayedFocusGain(true)
                    .setOnAudioFocusChangeListener(Klang::geaendert, new Handler(Looper.getMainLooper()))
                    .build();
            frage(c);
        } else {
            verwalter(c).abandonAudioFocusRequest(anfrage);
            anfrage = null;
        }
    }

    private static void frage(Context c) {
        int r = verwalter(c).requestAudioFocus(anfrage);
        abgelehnt = r == AudioManager.AUDIOFOCUS_REQUEST_FAILED;
        // Aufgeschoben (Anruf): still, bis geaendert() ihn meldet
        fokus(r == AudioManager.AUDIOFOCUS_REQUEST_GRANTED ? VOLL : STUMM);
    }

    private static void geaendert(int was) {
        // Eine späte Meldung nach dem Abgeben ändert nichts mehr
        if (anfrage == null) return;
        if (was == AudioManager.AUDIOFOCUS_GAIN) fokus(VOLL);
        else if (was == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) fokus(LEISE);
        else fokus(STUMM);
    }

    private static AudioManager verwalter(Context c) {
        return c.getApplicationContext().getSystemService(AudioManager.class);
    }

    private static native void fokus(int stufe);
}
