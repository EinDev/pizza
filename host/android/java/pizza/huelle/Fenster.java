package pizza.huelle;

import android.util.SparseArray;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;

/**
 * Herd-Fenster: eine {@link SurfaceView}, auf die der Herd-Faden in Rust direkt zeichnet (Vulkan bzw. OpenGL ES), und die Eingaben.
 * Ein Finger ist die linke Maustaste, dazu Maus und Tastatur, wie im Fenster der EXE.
 */
final class Fenster implements Ansicht, SurfaceHolder.Callback {
    private final Huelle huelle;
    private final Flaeche flaeche;
    /** Wessen Fläche bei Rust angemeldet ist; eine alte Activity darf die Fläche der neuen nicht abmelden. */
    private static Fenster angemeldet;
    private boolean geschlossen;
    private int knoepfe;
    /** Finger, der als Maus zählt (−1 = keiner); weitere Finger zählen nicht. */
    private int finger = -1;
    /** Letzte Lage der Maus für die Rohbewegung, NaN = unbekannt. */
    private float mausX = Float.NaN, mausY;
    /** Gedrückte Tasten mit dem gemeldeten Namen: Beim Loslassen kann die Umschalttaste schon oben sein (A gedrückt, a losgelassen). */
    private final SparseArray<String> tasten = new SparseArray<>();

    Fenster(Huelle h) {
        huelle = h;
        flaeche = new Flaeche(h);
        flaeche.getHolder().addCallback(this);
        flaeche.setFocusable(true);
        flaeche.setFocusableInTouchMode(true);
        // sonst legt Android mit Tastatur oder Maus einen grauen Schleier über das ganze Bild
        flaeche.setDefaultFocusHighlightEnabled(false);
        flaeche.setKeepScreenOn(true);
        verbinde();
    }

    @Override
    public View sicht() {
        return flaeche;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.TITEL) {
            huelle.titel(text);
            geschlossen = false;
        }
    }

    @Override
    public void gezeigt(boolean an) {
        if (!an) allesLos();
    }

    @Override
    public boolean vollbild() {
        return true;
    }

    /** Zurück schließt das Fenster ({@code geschlossen} ans Programm); läuft das Programm dann noch, verlässt ein zweites Zurück die App. */
    @Override
    public boolean zurueck() {
        if (geschlossen) return false;
        geschlossen = true;
        schliessen();
        return true;
    }

    @Override
    public void entferne() {
        flaeche.getHolder().removeCallback(this);
        surfaceDestroyed(flaeche.getHolder());
    }

    // ------------------------------------------------------------ Fläche

    @Override
    public void surfaceCreated(SurfaceHolder h) {}

    /** Kommt nach {@link #surfaceCreated} immer mindestens einmal. */
    @Override
    public void surfaceChanged(SurfaceHolder h, int format, int breite, int hoehe) {
        if (angemeldet == this) {
            groesse(breite, hoehe);
        } else {
            angemeldet = this;
            flaeche(h.getSurface(), breite, hoehe);
        }
    }

    /** Danach darf niemand mehr auf die Fläche zeichnen: wartet auf den Herd-Faden. */
    @Override
    public void surfaceDestroyed(SurfaceHolder h) {
        if (angemeldet != this) return;
        angemeldet = null;
        flaecheWeg();
    }

    // ------------------------------------------------------------ Eingaben

    private boolean beruehrt(MotionEvent e) {
        int art = e.getActionMasked();
        if (art == MotionEvent.ACTION_CANCEL) {
            allesLos();
            return true;
        }
        if (art == MotionEvent.ACTION_DOWN) flaeche.requestFocus();
        if (e.isFromSource(InputDevice.SOURCE_MOUSE)) {
            mausNach(e);
            setzeKnoepfe(art == MotionEvent.ACTION_UP ? 0 : maus(e.getButtonState()));
            return true;
        }
        if (art == MotionEvent.ACTION_DOWN) finger = e.getPointerId(0);
        int i = finger < 0 ? -1 : e.findPointerIndex(finger);
        if (i < 0) return true;
        zeiger(e.getX(i), e.getY(i));
        if (art == MotionEvent.ACTION_DOWN) {
            setzeKnoepfe(1);
        } else if (art == MotionEvent.ACTION_UP || art == MotionEvent.ACTION_POINTER_UP && e.getActionIndex() == i) {
            finger = -1;
            setzeKnoepfe(0);
        }
        return true;
    }

    /** Lage und Rohbewegung der Maus; diese in logischen Pixeln wie im Fenster der EXE. */
    private void mausNach(MotionEvent e) {
        float x = e.getX(), y = e.getY();
        if (!Float.isNaN(mausX)) {
            float s = huelle.getResources().getDisplayMetrics().density;
            bewegung((x - mausX) / s, (y - mausY) / s);
        }
        mausX = x;
        mausY = y;
        zeiger(x, y);
    }

    /** Fokus weg, Geste abgebrochen, andere Ansicht vorn. */
    private void allesLos() {
        knoepfe = 0;
        finger = -1;
        mausX = Float.NaN;
        tasten.clear();
        loslassen();
    }

    private boolean mausbewegung(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return false;
        if (e.getActionMasked() == MotionEvent.ACTION_HOVER_MOVE) {
            mausNach(e);
        } else if (e.getActionMasked() == MotionEvent.ACTION_SCROLL) {
            rad(-e.getAxisValue(MotionEvent.AXIS_VSCROLL));
        } else {
            return false;
        }
        return true;
    }

    private static int maus(int android) {
        return ((android & MotionEvent.BUTTON_PRIMARY) != 0 ? 1 : 0)
                | ((android & MotionEvent.BUTTON_SECONDARY) != 0 ? 2 : 0)
                | ((android & MotionEvent.BUTTON_TERTIARY) != 0 ? 4 : 0);
    }

    private void setzeKnoepfe(int neu) {
        for (int bit = 1; bit <= 4; bit <<= 1) {
            if (((neu ^ knoepfe) & bit) != 0) knopf(bit, (neu & bit) != 0);
        }
        knoepfe = neu;
    }

    private boolean gedrueckt(KeyEvent e, boolean unten) {
        String name = unten ? null : tasten.get(e.getKeyCode());
        if (name == null) name = tastenname(e);
        if (name == null) return false;
        if (unten) tasten.put(e.getKeyCode(), name);
        else tasten.remove(e.getKeyCode());
        if (e.getRepeatCount() == 0) taste(name, unten);
        return true;
    }

    /** Name wie {@code KeyboardEvent.key} im Browser; {@code null} = gehört dem System (Zurück, Lautstärke …). */
    private static String tastenname(KeyEvent e) {
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_DPAD_LEFT: return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_UP: return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "ArrowDown";
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_DPAD_CENTER: return "Enter";
            case KeyEvent.KEYCODE_ESCAPE: return "Escape";
            case KeyEvent.KEYCODE_TAB: return "Tab";
            case KeyEvent.KEYCODE_DEL: return "Backspace";
            case KeyEvent.KEYCODE_FORWARD_DEL: return "Delete";
            case KeyEvent.KEYCODE_INSERT: return "Insert";
            case KeyEvent.KEYCODE_MOVE_HOME: return "Home";
            case KeyEvent.KEYCODE_MOVE_END: return "End";
            case KeyEvent.KEYCODE_PAGE_UP: return "PageUp";
            case KeyEvent.KEYCODE_PAGE_DOWN: return "PageDown";
            case KeyEvent.KEYCODE_SHIFT_LEFT:
            case KeyEvent.KEYCODE_SHIFT_RIGHT: return "Shift";
            case KeyEvent.KEYCODE_CTRL_LEFT:
            case KeyEvent.KEYCODE_CTRL_RIGHT: return "Control";
            case KeyEvent.KEYCODE_ALT_LEFT: return "Alt";
            default:
        }
        int c = e.getKeyCode();
        if (c >= KeyEvent.KEYCODE_F1 && c <= KeyEvent.KEYCODE_F12) return "F" + (c - KeyEvent.KEYCODE_F1 + 1);
        // Strg und Alt ändern den Namen nicht (Strg+A bleibt „a“)
        int zeichen = e.getUnicodeChar(e.getMetaState() & ~(KeyEvent.META_CTRL_MASK | KeyEvent.META_ALT_LEFT_ON | KeyEvent.META_ALT_ON));
        return zeichen >= ' ' && (zeichen & android.view.KeyCharacterMap.COMBINING_ACCENT) == 0
                ? new String(Character.toChars(zeichen)) : null;
    }

    private final class Flaeche extends SurfaceView {
        Flaeche(Huelle h) {
            super(h);
        }

        @Override
        public boolean onTouchEvent(MotionEvent e) {
            return beruehrt(e);
        }

        @Override
        public boolean onGenericMotionEvent(MotionEvent e) {
            return mausbewegung(e) || super.onGenericMotionEvent(e);
        }

        @Override
        public boolean onKeyDown(int c, KeyEvent e) {
            return gedrueckt(e, true) || super.onKeyDown(c, e);
        }

        @Override
        public boolean onKeyUp(int c, KeyEvent e) {
            return gedrueckt(e, false) || super.onKeyUp(c, e);
        }

        @Override
        public void onWindowFocusChanged(boolean da) {
            super.onWindowFocusChanged(da);
            if (!da) allesLos();
        }
    }

    // Eingänge in src/fenster.rs
    private static native void verbinde();
    private static native void flaeche(android.view.Surface s, int breite, int hoehe);
    private static native void groesse(int breite, int hoehe);
    private static native void flaecheWeg();
    private static native void schliessen();
    private static native void zeiger(float x, float y);
    private static native void knopf(int bit, boolean unten);
    static native void bewegung(float dx, float dy);
    private static native void rad(float rasten);
    static native void gefangen(boolean an);
    private static native void loslassen();
    private static native void taste(String name, boolean unten);
}
