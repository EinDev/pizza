package pizza.huelle;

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
    /** Die Fläche ist bei Rust angemeldet. */
    private boolean angemeldet;
    private boolean geschlossen;
    private int knoepfe;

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
        if (!an) loslassen();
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
        if (angemeldet) surfaceDestroyed(flaeche.getHolder());
    }

    // ------------------------------------------------------------ Fläche

    @Override
    public void surfaceCreated(SurfaceHolder h) {}

    /** Kommt nach {@link #surfaceCreated} immer mindestens einmal. */
    @Override
    public void surfaceChanged(SurfaceHolder h, int format, int breite, int hoehe) {
        if (angemeldet) {
            groesse(breite, hoehe);
        } else {
            angemeldet = true;
            flaeche(h.getSurface(), breite, hoehe);
        }
    }

    /** Danach darf niemand mehr auf die Fläche zeichnen: wartet auf den Herd-Faden. */
    @Override
    public void surfaceDestroyed(SurfaceHolder h) {
        angemeldet = false;
        flaecheWeg();
    }

    // ------------------------------------------------------------ Eingaben

    private boolean beruehrt(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                flaeche.requestFocus();
                zeiger(e.getX(), e.getY());
                setzeKnoepfe(e.isFromSource(InputDevice.SOURCE_MOUSE) ? maus(e.getButtonState()) : 1);
                return true;
            case MotionEvent.ACTION_MOVE:
                zeiger(e.getX(), e.getY());
                if (e.isFromSource(InputDevice.SOURCE_MOUSE)) setzeKnoepfe(maus(e.getButtonState()));
                return true;
            case MotionEvent.ACTION_UP:
                zeiger(e.getX(), e.getY());
                setzeKnoepfe(0);
                return true;
            case MotionEvent.ACTION_CANCEL:
                knoepfe = 0;
                loslassen();
                return true;
            default:
                // weitere Finger zählen nicht (die Maus hat auch nur einen Zeiger)
                return true;
        }
    }

    private boolean mausbewegung(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return false;
        if (e.getActionMasked() == MotionEvent.ACTION_HOVER_MOVE) {
            zeiger(e.getX(), e.getY());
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
        String name = tastenname(e);
        if (name == null) return false;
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
        return zeichen > ' ' - 1 && (zeichen & android.view.KeyCharacterMap.COMBINING_ACCENT) == 0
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
            if (!da) {
                knoepfe = 0;
                loslassen();
            }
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
