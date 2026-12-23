package pizza.huelle;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.PixelCopy;
import android.view.SurfaceView;
import android.view.Window;
import android.webkit.WebView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Hält fest, was für einen Fehlerbericht nötig ist (K-191). Je Lauf ein Ordner {@code files/diagnose/<Beginn in ms>}:
 * {@code protokoll} (diese Klasse und {@code src/system.rs}, Zeilen {@code ms⇥quelle⇥text}), {@code fahrt} (alles, was von außen ins Programm
 * kam, {@code host/src/fahrt.rs}), {@code umgebung}, {@code bild.jpg} und {@code seite.json} vom letzten Verlassen der App, {@code absturz} als Merker und
 * {@code ende}/{@code spur} mit dem, was Android über das Ende weiß. Nichts davon verlässt die App, bevor es jemand in {@link Melden} teilt.
 */
final class Protokoll {
    private Protokoll() {}

    static final String ORDNER = "diagnose";
    /** Liegt sie im APK, gibt es keine Fehlerberichte. */
    private static final String AUS = "ohne_fehlerbericht";
    private static final int LAEUFE = 4, HOECHSTENS = 1 << 20, STAU_MS = 2000;

    /** Ordner dieses Laufs; {@code null}: Fehlerberichte sind aus. */
    private static File lauf;
    private static FileOutputStream datei;
    private static int bytes;
    private static Handler neben;
    private static boolean begonnen;

    static boolean an() {
        return lauf != null;
    }

    /** Ordner für Rust, leer: aus. */
    static String ordner() {
        return lauf == null ? "" : lauf.getPath();
    }

    /** Einmal je Prozess, vor allem anderen. */
    static void beginne(Context app) {
        if (begonnen) return;
        begonnen = true;
        HandlerThread t = new HandlerThread("pizza-diagnose", android.os.Process.THREAD_PRIORITY_BACKGROUND);
        t.start();
        neben = new Handler(t.getLooper());
        File alle = new File(app.getFilesDir(), ORDNER);
        try {
            app.getAssets().open(AUS).close();
            neben.post(() -> {
                loesche(alle);
                app.getSystemService(ShortcutManager.class).removeAllDynamicShortcuts();
            });
            return;
        } catch (IOException e) {
            // gibt es nicht: an
        }
        File neu = new File(alle, String.valueOf(System.currentTimeMillis()));
        if (!neu.mkdirs()) return;
        try {
            datei = new FileOutputStream(new File(neu, "protokoll"), true);
        } catch (IOException e) {
            Log.w("pizza", "Protokoll", e);
            return;
        }
        lauf = neu;
        Thread.UncaughtExceptionHandler bisher = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((faden, e) -> {
            StringWriter s = new StringWriter();
            e.printStackTrace(new PrintWriter(s));
            zeile("absturz", faden.getName() + ": " + s);
            schreibe(new File(neu, "absturz"), String.valueOf(e));
            if (bisher != null) bisher.uncaughtException(faden, e);
        });
        neben.post(() -> {
            File[] laeufe = laeufe(app);
            for (int i = LAEUFE; i < laeufe.length; i++) loesche(laeufe[i]);
            schreibe(new File(neu, "umgebung"), umgebung(app));
            verknuepfung(app);
        });
        waechter(new Handler(Looper.getMainLooper()));
    }

    /** Ordner aller Läufe, der neueste zuerst. */
    static File[] laeufe(Context app) {
        File[] f = new File(app.getFilesDir(), ORDNER).listFiles(File::isDirectory);
        if (f == null) return new File[0];
        // Millisekunden seit 1970: gleich lang, also wie Text
        Arrays.sort(f, Collections.reverseOrder());
        return f;
    }

    static synchronized void zeile(String quelle, String text) {
        if (datei == null || bytes > HOECHSTENS) return;
        byte[] b = (System.currentTimeMillis() + "\t" + quelle + "\t" + text.trim().replace("\n", "\n\t\t") + "\n").getBytes(StandardCharsets.UTF_8);
        bytes += b.length;
        try {
            datei.write(b);
        } catch (IOException e) {
            datei = null;
        }
    }

    static void schreibe(File f, String text) {
        try (FileOutputStream o = new FileOutputStream(f)) {
            o.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w("pizza", "Protokoll", e);
        }
    }

    private static void loesche(File f) {
        File[] kinder = f.listFiles();
        if (kinder != null) for (File k : kinder) loesche(k);
        f.delete();
    }

    /** Antwortet der UI-Faden nicht, steht im Protokoll, wo er hängt. */
    private static void waechter(Handler haupt) {
        long[] zuletzt = {SystemClock.uptimeMillis(), 0};
        Runnable puls = () -> zuletzt[0] = SystemClock.uptimeMillis();
        neben.postDelayed(new Runnable() {
            @Override
            public void run() {
                long still = SystemClock.uptimeMillis() - zuletzt[0];
                if (still > 2 * STAU_MS && zuletzt[1] != zuletzt[0]) {
                    zuletzt[1] = zuletzt[0];
                    StringBuilder s = new StringBuilder("UI-Faden steht seit " + still + " ms");
                    for (StackTraceElement e : haupt.getLooper().getThread().getStackTrace()) s.append("\n").append(e);
                    zeile("stau", s.toString());
                }
                haupt.removeCallbacks(puls);
                haupt.post(puls);
                neben.postDelayed(this, STAU_MS);
            }
        }, STAU_MS);
    }

    @SuppressWarnings("deprecation")
    private static String umgebung(Context app) {
        StringBuilder s = new StringBuilder();
        try {
            PackageInfo p = app.getPackageManager().getPackageInfo(app.getPackageName(), 0);
            s.append("App: ").append(p.packageName).append(' ').append(p.versionName).append(" (").append(p.versionCode).append("), installiert ").append(p.firstInstallTime).append(", aktualisiert ").append(p.lastUpdateTime);
        } catch (PackageManager.NameNotFoundException e) {
            s.append("App: ?");
        }
        Configuration c = app.getResources().getConfiguration();
        DisplayMetrics m = app.getResources().getDisplayMetrics();
        ActivityManager.MemoryInfo i = new ActivityManager.MemoryInfo();
        app.getSystemService(ActivityManager.class).getMemoryInfo(i);
        PackageInfo w = WebView.getCurrentWebViewPackage();
        return s.append("\nGerät: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append(" (").append(Build.DEVICE).append("), ").append(Build.HARDWARE)
                .append("\nAndroid: ").append(Build.VERSION.RELEASE).append(" (API ").append(Build.VERSION.SDK_INT).append("), ").append(Build.DISPLAY)
                .append("\nABI: ").append(Arrays.toString(Build.SUPPORTED_ABIS))
                .append("\nWebView: ").append(w == null ? "keine" : w.packageName + " " + w.versionName)
                .append("\nBildschirm: ").append(m.widthPixels).append(" × ").append(m.heightPixels).append(", Dichte ").append(m.density)
                .append("\nEinstellungen: ").append(c)
                .append("\nSprache: ").append(Locale.getDefault()).append(", Zeitzone ").append(TimeZone.getDefault().getID())
                .append("\nSpeicher: ").append(i.availMem >> 20).append(" von ").append(i.totalMem >> 20).append(" MiB frei").append(i.lowMemory ? ", knapp" : "")
                .append("\nPlatz: ").append(app.getFilesDir().getUsableSpace() >> 20).append(" MiB frei\n").toString();
    }

    /** Langer Druck auf das App-Symbol → „Fehler melden“: geht auch, wenn die App hängt oder beim Start abstürzt. */
    private static void verknuepfung(Context app) {
        try {
            app.getSystemService(ShortcutManager.class).setDynamicShortcuts(Collections.singletonList(new ShortcutInfo.Builder(app, "melden")
                    .setShortLabel(app.getString(R.string.melden)).setIcon(Icon.createWithResource(app, android.R.drawable.ic_menu_send))
                    .setIntent(new Intent(Intent.ACTION_VIEW, null, app, Melden.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK)).build()));
        } catch (RuntimeException e) {
            Log.w("pizza", "Verknüpfung", e);
        }
    }

    // ------------------------------------------------------------ Letztes Ende

    /** Sieht nach, wie der vorige Lauf endete; {@code abgestuerzt} läuft (einmal je Absturz) im UI-Faden. */
    static void pruefeEnde(Context app, Runnable abgestuerzt) {
        if (lauf == null) return;
        neben.post(() -> {
            File[] alle = laeufe(app);
            if (alle.length < 2) return;
            File vorher = alle[1], merker = new File(vorher, "absturz"), gefragt = new File(vorher, "gefragt");
            if (gefragt.exists()) return;
            if (Build.VERSION.SDK_INT >= 30) ausAndroid(app, vorher, merker);
            schreibe(gefragt, "");
            if (merker.exists()) new Handler(Looper.getMainLooper()).post(abgestuerzt);
        });
    }

    private static void ausAndroid(Context app, File vorher, File merker) {
        long von = Long.parseLong(vorher.getName()), bis = Long.parseLong(lauf.getName());
        for (ApplicationExitInfo e : app.getSystemService(ActivityManager.class).getHistoricalProcessExitReasons(null, 0, 16)) {
            if (e.getTimestamp() < von || e.getTimestamp() > bis || !app.getPackageName().equals(e.getProcessName())) continue;
            int g = e.getReason();
            schreibe(new File(vorher, "ende"), e.toString());
            boolean schlimm = g == ApplicationExitInfo.REASON_CRASH || g == ApplicationExitInfo.REASON_CRASH_NATIVE || g == ApplicationExitInfo.REASON_ANR
                    || g == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE
                    || g == ApplicationExitInfo.REASON_LOW_MEMORY && e.getImportance() <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE;
            if (schlimm && !merker.exists()) schreibe(merker, "Android: " + e);
            try (InputStream s = e.getTraceInputStream()) {
                if (s != null) {
                    try (FileOutputStream o = new FileOutputStream(new File(vorher, "spur"))) {
                        kopiere(s, o);
                    }
                }
            } catch (IOException x) {
                Log.w("pizza", "Protokoll", x);
            }
            return;
        }
    }

    static void kopiere(InputStream von, OutputStream nach) throws IOException {
        byte[] b = new byte[1 << 16];
        int n;
        while ((n = von.read(b)) > 0) nach.write(b, 0, n);
    }

    // ------------------------------------------------------------ Letztes Bild

    /** Beim Verlassen der App (auch der Weg zu „Fehler melden“): was gerade zu sehen ist, in halber Größe. */
    static void bild(Activity a, SurfaceView flaeche) {
        if (lauf == null) return;
        Window w = a.getWindow();
        int b = w.getDecorView().getWidth(), h = w.getDecorView().getHeight();
        if (b < 2 || h < 2) return;
        Bitmap bild = Bitmap.createBitmap(b / 2, h / 2, Bitmap.Config.ARGB_8888);
        PixelCopy.OnPixelCopyFinishedListener fertig = r -> {
            if (r == PixelCopy.SUCCESS) {
                try (FileOutputStream o = new FileOutputStream(new File(lauf, "bild.jpg"))) {
                    bild.compress(Bitmap.CompressFormat.JPEG, 80, o);
                } catch (IOException e) {
                    Log.w("pizza", "Bild", e);
                }
            } else zeile("huelle", "kein Bild: " + r);
            bild.recycle();
        };
        try {
            if (flaeche != null) PixelCopy.request(flaeche, bild, fertig, neben);
            else PixelCopy.request(w, bild, fertig, neben);
        } catch (IllegalArgumentException e) {
            // die Fläche ist schon weg
            zeile("huelle", "kein Bild: " + e.getMessage());
        }
    }

    /** Aufbau der Theke-Seite: So lässt sich nachsehen, was wo stand. */
    static void seite(WebView w) {
        if (lauf == null) return;
        File ziel = new File(lauf, "seite.json");
        w.evaluateJavascript("(function(){return {breite:innerWidth,hoehe:innerHeight,rollt:scrollY,elemente:[].slice.call(document.querySelectorAll('body *'),0,3000).map(function(e){"
                + "var r=e.getBoundingClientRect();return [e.tagName,e.className&&String(e.className),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),"
                + "e.children.length?'':(e.value||e.textContent||'').slice(0,80)]})}})()", s -> neben.post(() -> schreibe(ziel, s)));
    }
}
