package pizza.huelle;

import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Build;
import android.util.SparseArray;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import java.util.Collections;

/**
 * Herd-Fenster: eine {@link SurfaceView}, auf die der Herd-Faden in Rust direkt zeichnet (Vulkan bzw. OpenGL ES), und die Eingaben.
 * Ein Finger ist die linke Maustaste, dazu Maus und Tastatur, wie im Fenster der EXE. Will das Programm die Maus fangen, bekommt es
 * am Touchscreen die Handy-Steuerung des Playgrounds; mit angeschlossener Maus fängt der nächste Klick ins Bild sie, Esc gibt sie
 * frei. Wo das Spielfeld liegt und was die Steuerung tut, rechnet Rust ({@code src/lage.rs}, {@code src/steuerung.rs}).
 */
final class Fenster implements Ansicht, SurfaceHolder.Callback {
    /** Bei gefangener Touchpad-Fläche: So viele Mauspixel entsprechen ihrer ganzen Breite. */
    private static final float TOUCHPAD_PIXEL = 1500;

    private final Huelle huelle;
    private final Buehne buehne;
    private final SurfaceView flaeche;
    /** Wessen Fläche bei Rust angemeldet ist; eine alte Activity darf die Fläche der neuen nicht abmelden. */
    private static Fenster angemeldet;
    /** Die Ansicht, der Rusts Bedienung gehört (Finger, Mausfang). */
    private static Fenster aktuell;
    private boolean geschlossen;
    private int knoepfe;
    /** Finger, der als Maus zählt (−1 = keiner); weitere Finger zählen nicht. */
    private int finger = -1;
    /** Letzte Lage der Maus für die Rohbewegung, NaN = unbekannt. */
    private float mausX = Float.NaN, mausY;
    /** Gedrückte Tasten mit dem gemeldeten Namen: Beim Loslassen kann die Umschalttaste schon oben sein (A gedrückt, a losgelassen). */
    private final SparseArray<String> tasten = new SparseArray<>();

    /** Seitenverhältnis des Spielfelds. */
    private float seiten = 16f / 9;
    /** Rand, unter dem nichts liegen darf: links, oben, rechts, unten. */
    private final int[] rand = new int[4];
    /** Fläche x, y, Breite, Höhe in der Ansicht und Breite, Höhe des Bildpuffers. */
    private final int[] lage = new int[6];

    /** {@code herd.mausFangen}: 0 nein, 1 ja, 2 ja und mit Sprungknopf. */
    private int fang;
    /** Handy-Steuerung, solange sie zu sehen ist. */
    private Steuerung steuerung;
    private boolean hilfeGezeigt;

    Fenster(Huelle h) {
        huelle = h;
        aktuell = this;
        flaeche = new SurfaceView(h);
        flaeche.getHolder().addCallback(this);
        flaeche.setKeepScreenOn(true);
        buehne = new Buehne(h);
        buehne.addView(flaeche, new FrameLayout.LayoutParams(0, 0, Gravity.TOP | Gravity.LEFT));
        verbinde();
    }

    @Override
    public View sicht() {
        return buehne;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.FELD) {
            seiten = Float.parseFloat(text);
            buehne.requestLayout();
        } else if (art == Nachricht.TITEL) {
            // neues Fenster des Programms (oder neue Activity): die Bedienung beginnt von vorn
            huelle.titel(text);
            geschlossen = false;
            hilfeGezeigt = false;
            mausFrei();
            entferneSteuerung();
            zeigeSteuerung();
        } else if (art == Nachricht.MAUSFANG && zahl != fang) {
            fang = (int) zahl;
            if (fang == 0) mausFrei();
            entferneSteuerung();
            zeigeSteuerung();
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
        if (aktuell == this) aktuell = null;
    }

    // ------------------------------------------------------------ Handy-Steuerung

    /** Zeigt sie, wenn das Programm die Maus fangen will, es einen Touchscreen gibt und keine Maus gefangen ist. */
    private void zeigeSteuerung() {
        if (fang == 0 || steuerung != null || aktuell != this || buehne.hasPointerCapture()
                || !huelle.getPackageManager().hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)) return;
        // ein Finger, der bis eben die Maus war, ist es nicht mehr
        finger = -1;
        setzeKnoepfe(0);
        steuerung(true, fang == 2);
        steuerung = new Steuerung(huelle, !hilfeGezeigt);
        hilfeGezeigt = true;
        buehne.addView(steuerung, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        ordne(buehne.getWidth(), buehne.getHeight());
        gestenAus(true);
    }

    private void entferneSteuerung() {
        if (steuerung == null) return;
        buehne.removeView(steuerung);
        steuerung = null;
        steuerung(false, false);
        gestenAus(false);
    }

    /**
     * Ein Daumen am Rand soll laufen, nicht „Zurück“ auslösen. Verlassen lässt sich das Spiel trotzdem: Ein Wisch vom oberen oder
     * unteren Rand holt die Systemleisten, danach gilt die Zurück-Geste wieder.
     */
    private void gestenAus(boolean aus) {
        if (Build.VERSION.SDK_INT < 29) return;
        buehne.setSystemGestureExclusionRects(aus ? Collections.singletonList(new Rect(0, 0, buehne.getWidth(), buehne.getHeight()))
                : Collections.<Rect>emptyList());
    }

    /** Alle Finger eines Ereignisses an die Steuerung. */
    private void steuere(MotionEvent e) {
        int art = e.getActionMasked();
        if (art == MotionEvent.ACTION_MOVE || art == MotionEvent.ACTION_CANCEL) {
            for (int i = 0; i < e.getPointerCount(); i++) steuere(e, i, art == MotionEvent.ACTION_MOVE ? 1 : 3);
        } else if (art == MotionEvent.ACTION_DOWN || art == MotionEvent.ACTION_POINTER_DOWN) {
            steuere(e, e.getActionIndex(), 0);
        } else if (art == MotionEvent.ACTION_UP || art == MotionEvent.ACTION_POINTER_UP) {
            boolean handballen = Build.VERSION.SDK_INT >= 33 && (e.getFlags() & MotionEvent.FLAG_CANCELED) != 0;
            steuere(e, e.getActionIndex(), handballen ? 3 : 2);
        }
        steuerung.zeichne();
    }

    private void steuere(MotionEvent e, int i, int was) {
        float d = dichte();
        finger(was, e.getPointerId(i), e.getX(i) / d, e.getY(i) / d, e.getEventTime());
    }

    // ------------------------------------------------------------ Mausfang

    /** Nur aus einem Klick: Android braucht dafür ein Fenster mit Fokus. */
    private void fangeMaus() {
        if (fang != 0 && !buehne.hasPointerCapture()) buehne.requestPointerCapture();
    }

    private void mausFrei() {
        if (buehne.hasPointerCapture()) buehne.releasePointerCapture();
    }

    private void mausGefangen(boolean an) {
        if (aktuell != this) return;
        mausX = Float.NaN;
        if (an) entferneSteuerung();
        gefangen(an);
        if (!an) zeigeSteuerung();
    }

    /** Gefangen meldet die Maus nur noch Bewegungen, ein Touchpad seine Finger. */
    private boolean gefangeneMaus(MotionEvent e) {
        int art = e.getActionMasked();
        if (art == MotionEvent.ACTION_SCROLL) {
            rad(-e.getAxisValue(MotionEvent.AXIS_VSCROLL));
        } else if (art == MotionEvent.ACTION_BUTTON_PRESS || art == MotionEvent.ACTION_BUTTON_RELEASE) {
            // wiederholt nur die Bewegung des Ereignisses davor; die Knöpfe stehen unten
        } else if (e.isFromSource(InputDevice.SOURCE_TOUCHPAD)) {
            InputDevice.MotionRange r = e.getDevice() == null ? null : e.getDevice().getMotionRange(MotionEvent.AXIS_X, InputDevice.SOURCE_TOUCHPAD);
            boolean weiter = art == MotionEvent.ACTION_MOVE && !Float.isNaN(mausX) && r != null && r.getRange() > 0;
            if (weiter) bewegung((e.getX() - mausX) * TOUCHPAD_PIXEL / r.getRange(), (e.getY() - mausY) * TOUCHPAD_PIXEL / r.getRange());
            // nach dem Aufsetzen und Abheben eines Fingers kann der erste ein anderer sein
            mausX = art == MotionEvent.ACTION_DOWN || art == MotionEvent.ACTION_MOVE ? e.getX() : Float.NaN;
            mausY = e.getY();
        } else {
            // alle seit dem letzten Mal zusammengefassten Bewegungen, unbeschleunigt wie im Fenster der EXE
            float dx = e.getX(), dy = e.getY();
            for (int i = 0; i < e.getHistorySize(); i++) {
                dx += e.getHistoricalX(i);
                dy += e.getHistoricalY(i);
            }
            if (dx != 0 || dy != 0) bewegung(dx, dy);
        }
        setzeKnoepfe(maus(e.getButtonState()));
        return true;
    }

    // ------------------------------------------------------------ Fläche

    /** Legt die Fläche auf das Spielfeld; der Bildpuffer kann gröber sein, dann vergrößert ihn der Bildschirm. */
    private void ordne(int breite, int hoehe) {
        if (breite == 0 || hoehe == 0) return;
        lage(breite, hoehe, rand[0], rand[1], rand[2], rand[3], seiten, dichte(), lage);
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) flaeche.getLayoutParams();
        p.leftMargin = lage[0];
        p.topMargin = lage[1];
        p.width = lage[2];
        p.height = lage[3];
        flaeche.getHolder().setFixedSize(lage[4], lage[5]);
        if (steuerung != null) {
            steuerung.rand(rand[0], rand[1], rand[2]);
            steuerung.zeichne();
        }
    }

    private float dichte() {
        return huelle.getResources().getDisplayMetrics().density;
    }

    /** Ausschnitt der Kamera; in einem frei verschiebbaren Fenster auch dessen Titelleiste. */
    private void raender(WindowInsets i) {
        int l = 0, o = 0, r = 0, u = 0;
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets n = i.getInsets(WindowInsets.Type.displayCutout() | WindowInsets.Type.captionBar());
            l = n.left;
            o = n.top;
            r = n.right;
            u = n.bottom;
        } else if (Build.VERSION.SDK_INT >= 28 && i.getDisplayCutout() != null) {
            l = i.getDisplayCutout().getSafeInsetLeft();
            o = i.getDisplayCutout().getSafeInsetTop();
            r = i.getDisplayCutout().getSafeInsetRight();
            u = i.getDisplayCutout().getSafeInsetBottom();
        }
        if (l == rand[0] && o == rand[1] && r == rand[2] && u == rand[3]) return;
        rand[0] = l;
        rand[1] = o;
        rand[2] = r;
        rand[3] = u;
        buehne.requestLayout();
    }

    @Override
    public void surfaceCreated(SurfaceHolder h) {}

    /** Kommt nach {@link #surfaceCreated} immer mindestens einmal. */
    @Override
    public void surfaceChanged(SurfaceHolder h, int format, int breite, int hoehe) {
        // 60 Takte je Sekunde: ein 90-Hz-Bildschirm soll auf 60 oder 120 Hz wechseln, sonst ruckelt es
        if (Build.VERSION.SDK_INT >= 30) h.getSurface().setFrameRate(60, Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE);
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
        if (art == MotionEvent.ACTION_DOWN) {
            buehne.requestFocus();
            // Bewegungen sofort statt gesammelt zum nächsten Bild: sonst bekommt ein Takt mal keine und der nächste doppelt
            buehne.requestUnbufferedDispatch(e);
        }
        if (e.isFromSource(InputDevice.SOURCE_MOUSE)) {
            if (art == MotionEvent.ACTION_CANCEL) {
                // kommt auch, wenn der Klick die Maus fängt: gedrückte Tasten gelten weiter
                setzeKnoepfe(0);
                return true;
            }
            mausNach(e);
            // der Klick selbst kommt wie jeder andere an
            if (art == MotionEvent.ACTION_DOWN) fangeMaus();
            setzeKnoepfe(art == MotionEvent.ACTION_UP ? 0 : maus(e.getButtonState()));
            return true;
        }
        if (art == MotionEvent.ACTION_DOWN && fang != 0) {
            // Finger statt der gefangenen Maus
            mausFrei();
            zeigeSteuerung();
        }
        if (steuerung != null) {
            steuere(e);
            return true;
        }
        if (art == MotionEvent.ACTION_CANCEL) {
            allesLos();
            return true;
        }
        if (art == MotionEvent.ACTION_DOWN) finger = e.getPointerId(0);
        int i = finger < 0 ? -1 : e.findPointerIndex(finger);
        if (i < 0) return true;
        zeige(e.getX(i), e.getY(i));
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
            float s = dichte();
            bewegung((x - mausX) / s, (y - mausY) / s);
        }
        mausX = x;
        mausY = y;
        zeige(x, y);
    }

    /** Lage in der Ansicht → Pixel des Bildpuffers; auch neben dem Spielfeld (wie der Rand im Fenster der EXE). */
    private void zeige(float x, float y) {
        if (lage[2] == 0 || lage[3] == 0) return;
        zeiger((x - lage[0]) * lage[4] / lage[2], (y - lage[1]) * lage[5] / lage[3]);
    }

    /** Fokus weg, Geste abgebrochen, andere Ansicht vorn. */
    private void allesLos() {
        if (aktuell != this) return;
        knoepfe = 0;
        finger = -1;
        mausX = Float.NaN;
        tasten.clear();
        loslassen();
        if (steuerung != null) steuerung.zeichne();
    }

    private boolean mausbewegung(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return false;
        if (e.getActionMasked() == MotionEvent.ACTION_HOVER_MOVE) {
            mausNach(e);
        } else if (e.getActionMasked() == MotionEvent.ACTION_SCROLL) {
            rad(-e.getAxisValue(MotionEvent.AXIS_VSCROLL));
        } else {
            // Zeiger verlässt die Ansicht: von wo er zurückkommt, ist keine Bewegung
            if (e.getActionMasked() == MotionEvent.ACTION_HOVER_EXIT) mausX = Float.NaN;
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
        // Knöpfe eines Gamepads kennt der Herd nicht (auch nicht am Rechner). Schlucken, sonst macht Android aus B ein „Zurück“ und
        // das Spiel wäre zu; Steuerkreuz und Knüppel kommen vom System als Pfeiltasten.
        if (KeyEvent.isGamepadButton(e.getKeyCode())) return true;
        // Esc gibt die gefangene Maus frei und geht nicht ans Programm
        if (e.getKeyCode() == KeyEvent.KEYCODE_ESCAPE && unten && buehne.hasPointerCapture()) {
            mausFrei();
            return true;
        }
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

    /** Ganze Ansicht: schwarz, darin die Fläche in der Größe des Spielfelds und die Steuerung; hier kommen alle Eingaben an. */
    private final class Buehne extends FrameLayout {
        Buehne(Huelle h) {
            super(h);
            setBackgroundColor(Color.BLACK);
            setContentDescription(h.getString(R.string.spielfeld));
            setFocusable(true);
            setFocusableInTouchMode(true);
            // sonst legt Android mit Tastatur oder Maus einen grauen Schleier über das ganze Bild
            setDefaultFocusHighlightEnabled(false);
        }

        @Override
        protected void onMeasure(int breite, int hoehe) {
            ordne(MeasureSpec.getSize(breite), MeasureSpec.getSize(hoehe));
            super.onMeasure(breite, hoehe);
        }

        @Override
        protected void onSizeChanged(int b, int h, int altB, int altH) {
            super.onSizeChanged(b, h, altB, altH);
            if (steuerung != null) gestenAus(true);
        }

        /** Andere Anzeigegröße oder der zweite Bildschirm eines Falthandys: Die Maße der Steuerung hängen an der Pixeldichte. */
        @Override
        protected void onConfigurationChanged(Configuration c) {
            super.onConfigurationChanged(c);
            if (steuerung == null || steuerung.dichte == dichte()) return;
            entferneSteuerung();
            zeigeSteuerung();
        }

        @Override
        public WindowInsets onApplyWindowInsets(WindowInsets i) {
            raender(i);
            return i;
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            // wie in beruehrt(), auch ohne gedrückten Knopf und bei gefangener Maus
            if (Build.VERSION.SDK_INT >= 30) requestUnbufferedDispatch(InputDevice.SOURCE_CLASS_POINTER | InputDevice.SOURCE_CLASS_TRACKBALL);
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
        public boolean onCapturedPointerEvent(MotionEvent e) {
            return gefangeneMaus(e);
        }

        @Override
        public void onPointerCaptureChange(boolean an) {
            super.onPointerCaptureChange(an);
            mausGefangen(an);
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
    private static native void flaeche(Surface s, int breite, int hoehe);
    private static native void groesse(int breite, int hoehe);
    private static native void flaecheWeg();
    private static native void schliessen();
    private static native void zeiger(float x, float y);
    private static native void knopf(int bit, boolean unten);
    private static native void bewegung(float dx, float dy);
    private static native void rad(float rasten);
    private static native void gefangen(boolean an);
    private static native void loslassen();
    private static native void taste(String name, boolean unten);
    private static native void lage(int breite, int hoehe, int links, int oben, int rechts, int unten, float seiten, float dichte, int[] aus);
    private static native void steuerung(boolean an, boolean springen);
    private static native void finger(int was, int id, float x, float y, long zeit);
    static native void steuerungsbild(float[] aus);
}
