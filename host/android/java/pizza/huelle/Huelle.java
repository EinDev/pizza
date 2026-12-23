package pizza.huelle;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

/**
 * Einzige Activity der App: zeigt die Ansicht, die das Programm braucht, und reicht Lebenslauf, Ränder und Zurück weiter.
 * Sie darf jederzeit neu entstehen (hell/dunkel, Sprache); das Programm läuft in {@code libpizza_host.so} weiter.
 */
public final class Huelle extends Activity {
    /** Wie {@code lauf::Ansicht} in Rust. */
    private static final int KONSOLE = 0, HERD = 1, THEKE = 2;

    private final Ansicht[] ansichten = new Ansicht[3];
    private FrameLayout rahmen;
    private Ansicht vorn;
    /** Zwischen onStart und onStop. */
    private boolean zuSehen;
    private String letzteRaender;
    private final Runnable zurKonsole = () -> zeige(KONSOLE);

    @Override
    protected void onCreate(Bundle stand) {
        super.onCreate(stand);
        Protokoll.beginne(getApplicationContext());
        Protokoll.zeile("huelle", "onCreate, " + (stand == null ? "neu" : "wieder aufgebaut") + ", " + getResources().getConfiguration());
        rahmen = new FrameLayout(this);
        setContentView(rahmen);
        rahmen.setOnApplyWindowInsetsListener((v, i) -> {
            raender(i);
            return i;
        });
        randlos();
        // Die Lautstärketasten meinen immer den Ton der App, auch wenn gerade nichts klingt
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::zurueck);
        }
        if (Kern.LADEFEHLER != null) {
            Protokoll.zeile("huelle", Kern.LADEFEHLER);
            TextView t = new TextView(this);
            t.setText(getString(R.string.ladefehler, Kern.LADEFEHLER));
            t.setTextColor(getColor(R.color.fehler));
            t.setPadding(48, 48, 48, 48);
            rahmen.addView(t);
            return;
        }
        if (stand == null) Protokoll.pruefeEnde(getApplicationContext(), this::abgestuerzt);
        // Gleich nach dem Verlassen wieder geöffnet, der alte Lauf ist zu Ende und nur sein Prozess noch da: von vorn
        if (Kern.verbinde(this, stand == null)) Neustart.starte(this);
    }

    @Override
    protected void onStart() {
        super.onStart();
        Protokoll.zeile("huelle", "onStart");
        zuSehen = true;
        Kern.sichtbar(this, true);
        if (vorn != null) vorn.sichtbar();
    }

    /** Solange noch alles zu sehen ist: Das Bild für einen Fehlerbericht entsteht jetzt. */
    @Override
    protected void onPause() {
        Protokoll.zeile("huelle", "onPause");
        if (vorn != null) vorn.festhalten();
        super.onPause();
    }

    @Override
    protected void onStop() {
        Protokoll.zeile("huelle", "onStop");
        zuSehen = false;
        Kern.sichtbar(this, false);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        Protokoll.zeile("huelle", "onDestroy" + (isFinishing() ? ", zu Ende" : ""));
        boolean letzte = Kern.trenne(this);
        rahmen.removeCallbacks(zurKonsole);
        for (Ansicht a : ansichten) if (a != null) a.entferne();
        super.onDestroy();
        // Wie die EXE: Fenster zu = Programm zu Ende. Der nächste Start beginnt in einem frischen Prozess von vorn.
        if (isFinishing() && letzte) Process.killProcess(Process.myPid());
    }

    /** Nachricht aus Rust ({@link Nachricht}). */
    void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.ANSICHT) {
            rahmen.removeCallbacks(zurKonsole);
            // Hat das Programm sein Fenster geschlossen, ist es meist gleich zu Ende: Die Konsole blitzte sonst nur kurz auf
            if (zahl == KONSOLE && vorn != null) rahmen.postDelayed(zurKonsole, 200);
            else zeige((int) zahl);
        } else if (art == Nachricht.SCHLIESSEN) {
            rahmen.removeCallbacks(zurKonsole);
            finishAndRemoveTask();
        } else if (art == Nachricht.TON) {
            Klang.nachricht(this, zahl);
        } else if (art == Nachricht.ABLAGE) {
            Kern.antwort(zahl, kopiere(text) ? "ja" : "nein");
        } else if (art == Nachricht.UEBERNAHME) {
            Uebernahme.starte(getApplicationContext(), zahl, text);
        } else {
            // Eine Ansicht, die es noch nicht gibt, holt sich ihren Stand beim Anlegen
            Ansicht a = ansichten[art / 100 - 1];
            if (a != null) a.nachricht(art, zahl, text);
        }
    }

    /** Der vorige Lauf endete mit einem Absturz. */
    private void abgestuerzt() {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this).setTitle(R.string.absturz).setMessage(R.string.absturz_frage)
                .setPositiveButton(R.string.melden, (d, w) -> melden()).setNegativeButton(R.string.spaeter, null).show();
    }

    void melden() {
        startActivity(new Intent(this, Melden.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
    }

    /** Wo getippt wurde, steht im Protokoll: Ein Tipp ohne Folge fehlt sonst in jeder Aufzeichnung. */
    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        int a = e.getActionMasked();
        if (a == MotionEvent.ACTION_DOWN || a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) {
            Protokoll.zeile("tipp", (a == MotionEvent.ACTION_DOWN ? "ab " : a == MotionEvent.ACTION_UP ? "auf " : "abgebrochen ") + Math.round(e.getX()) + " " + Math.round(e.getY()));
        }
        return super.dispatchTouchEvent(e);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        Protokoll.zeile("huelle", "Einstellungen: " + c);
    }

    private boolean kopiere(String text) {
        try {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText(getTitle(), text));
            return true;
        } catch (RuntimeException e) {
            // zu groß für den Systemdienst, vom Gerät verboten
            Log.w("pizza", "Zwischenablage", e);
            return false;
        }
    }

    /** Sieht der Nutzer diese Ansicht gerade? */
    boolean zeigt(Ansicht a) {
        return zuSehen && vorn == a;
    }

    private void zeige(int welche) {
        Ansicht a = ansichten[welche];
        if (a == null) {
            a = welche == HERD ? new Fenster(this) : welche == THEKE ? new Theke(this) : new Konsole(this);
            ansichten[welche] = a;
            rahmen.addView(a.sicht(), new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        if (vorn == a) return;
        if (vorn != null) {
            vorn.sicht().setVisibility(View.GONE);
            vorn.gezeigt(false);
        }
        vorn = a;
        Protokoll.zeile("huelle", "Ansicht " + a.getClass().getSimpleName());
        a.sicht().setVisibility(View.VISIBLE);
        a.sicht().requestFocus();
        a.gezeigt(true);
        leisten();
        rahmen.requestApplyInsets();
    }

    /** Name für die Übersicht der letzten Apps; das Fenster selbst hat keine Titelzeile. */
    @SuppressWarnings("deprecation")
    void titel(String t) {
        if (!t.isEmpty()) setTaskDescription(new ActivityManager.TaskDescription(t));
    }

    // ------------------------------------------------------------ Zurück

    private void zurueck() {
        boolean bleibt = vorn != null && vorn.zurueck();
        Protokoll.zeile("huelle", "Zurück" + (bleibt ? "" : ", App schließt"));
        if (!bleibt) finishAndRemoveTask();
    }

    /** Bis Android 12; danach meldet sich der {@link OnBackInvokedDispatcher}. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        zurueck();
    }

    // ------------------------------------------------------------ Ränder und Leisten

    @SuppressWarnings("deprecation")
    private void randlos() {
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = getWindow().getAttributes();
            p.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(p);
        }
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else leisten();
    }

    private boolean vollbild() {
        return vorn != null && vorn.vollbild();
    }

    /** Vollbild: Leisten weg, ein Wisch vom Rand holt sie kurz zurück. */
    @SuppressWarnings("deprecation")
    private void leisten() {
        boolean voll = vollbild();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (voll) c.hide(WindowInsets.Type.systemBars());
            else c.show(WindowInsets.Type.systemBars());
        } else {
            View d = getWindow().getDecorView();
            int hell = d.getSystemUiVisibility() & (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            int f = hell | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            if (voll) f |= View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
            d.setSystemUiVisibility(f);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean da) {
        super.onWindowFocusChanged(da);
        // Dialoge und die Übersicht setzen die Leisten zurück
        if (da) {
            leisten();
            Klang.vorn(this);
        }
    }

    @SuppressWarnings("deprecation")
    private void raender(WindowInsets i) {
        if (vollbild()) {
            rahmen.setPadding(0, 0, 0, 0);
        } else if (Build.VERSION.SDK_INT >= 30) {
            Insets r = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            rahmen.setPadding(r.left, r.top, r.right, r.bottom);
        } else {
            rahmen.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
        }
        String r = "Ränder " + rahmen.getPaddingLeft() + " " + rahmen.getPaddingTop() + " " + rahmen.getPaddingRight() + " " + rahmen.getPaddingBottom();
        if (!r.equals(letzteRaender)) Protokoll.zeile("huelle", letzteRaender = r);
    }
}
