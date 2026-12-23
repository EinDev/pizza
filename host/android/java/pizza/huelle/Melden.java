package pizza.huelle;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * „Fehler melden“ (K-191): packt die Läufe aus {@link Protokoll} samt Programm in eine Datei, die der Nutzer teilt oder speichert – nie die
 * App von sich aus. Eigener Prozess: geht auch, wenn die App hängt oder gleich beim Start abstürzt.
 */
public final class Melden extends Activity {
    private static final int SPEICHERN = 1, TEILEN = 2;
    /** Was ohne Haken fehlt: Darin stehen Eingaben und gespeicherte Daten. */
    private static final Set<String> EINGABEN = new HashSet<>(Arrays.asList("fahrt", "bild.jpg", "seite.json"));
    private static final int VORSCHAU = 20_000;

    private EditText wort;
    private CheckBox mit;
    private TextView stand;
    private Button teilen, speichern;

    @Override
    protected void onCreate(Bundle alt) {
        super.onCreate(alt);
        int p = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(p, p, p, p);
        TextView kopf = text(getString(R.string.melden), 24);
        kopf.setTypeface(null, Typeface.BOLD);
        if (Build.VERSION.SDK_INT >= 28) kopf.setAccessibilityHeading(true);
        l.addView(kopf);
        l.addView(text(getString(R.string.melden_was), 16));
        wort = new EditText(this);
        wort.setHint(R.string.melden_wort);
        wort.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        l.addView(wort);
        mit = new CheckBox(this);
        mit.setText(R.string.melden_mit);
        mit.setChecked(true);
        l.addView(mit);
        teilen = knopf(R.string.melden_teilen, TEILEN);
        speichern = knopf(R.string.melden_speichern, SPEICHERN);
        l.addView(teilen);
        l.addView(speichern);
        stand = text("", 16);
        stand.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        l.addView(stand);
        TextView vorschau = text(vorschau(), 12);
        vorschau.setTypeface(Typeface.MONOSPACE);
        vorschau.setTextIsSelectable(true);
        l.addView(vorschau);
        ScrollView s = new ScrollView(this);
        s.addView(l);
        s.setOnApplyWindowInsetsListener((v, i) -> {
            raender(v, i);
            return i;
        });
        setContentView(s);
    }

    @SuppressWarnings("deprecation")
    private static void raender(View v, WindowInsets i) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets r = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(r.left, r.top, r.right, r.bottom);
        } else {
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
        }
    }

    private TextView text(String t, int groesse) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(groesse);
        v.setTextColor(getColor(R.color.text));
        int a = Math.round(8 * getResources().getDisplayMetrics().density);
        v.setPadding(0, a, 0, a);
        return v;
    }

    private Button knopf(int t, int was) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setOnClickListener(v -> beginne(was));
        b.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return b;
    }

    /** Umgebung und Protokoll des letzten Laufs, zum Nachlesen. */
    private String vorschau() {
        File[] laeufe = Protokoll.laeufe(this);
        if (laeufe.length == 0) return getString(R.string.melden_leer);
        StringBuilder s = new StringBuilder();
        for (String d : new String[] {"umgebung", "absturz", "ende", "protokoll"}) {
            File f = new File(laeufe[0], d);
            if (!f.exists()) continue;
            try (FileInputStream i = new FileInputStream(f)) {
                long zuviel = f.length() - VORSCHAU;
                if (zuviel > 0) i.skip(zuviel);
                byte[] b = new byte[(int) Math.min(f.length(), VORSCHAU)];
                int n = i.read(b);
                s.append("== ").append(d).append('\n').append(new String(b, 0, Math.max(n, 0), StandardCharsets.UTF_8)).append('\n');
            } catch (IOException e) {
                s.append(e).append('\n');
            }
        }
        return s.toString();
    }

    // ------------------------------------------------------------ Datei

    private String name() {
        String app = getApplicationInfo().loadLabel(getPackageManager()).toString().replaceAll("[^\\p{L}\\p{N}]+", "-");
        return app + "-Fehler-" + new SimpleDateFormat("yyyy-MM-dd-HHmmss", Locale.ROOT).format(new Date()) + ".zip";
    }

    private void beginne(int was) {
        String name = name();
        if (Build.VERSION.SDK_INT < 29) {
            // Ohne Berechtigung kommt man dort nur über den Speichern-Dialog in „Downloads“
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/zip").putExtra(Intent.EXTRA_TITLE, name), was);
            return;
        }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
        try {
            schreibe(getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v), name, was);
        } catch (RuntimeException e) {
            gescheitert(e);
        }
    }

    @Override
    protected void onActivityResult(int was, int wie, Intent i) {
        if (wie == RESULT_OK && i != null && i.getData() != null) schreibe(i.getData(), name(), was);
    }

    private void schreibe(Uri ziel, String name, int was) {
        knoepfe(false);
        stand.setText(R.string.melden_moment);
        boolean alles = mit.isChecked();
        String w = wort.getText().toString();
        new Thread(() -> {
            try (OutputStream o = getContentResolver().openOutputStream(ziel)) {
                if (o == null) throw new IOException("kein Zugriff");
                packe(o, w, alles);
            } catch (IOException | RuntimeException e) {
                runOnUiThread(() -> gescheitert(e));
                return;
            }
            runOnUiThread(() -> {
                knoepfe(true);
                stand.setText(getString(R.string.melden_fertig, name));
                if (was == TEILEN) {
                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("application/zip").putExtra(Intent.EXTRA_STREAM, ziel)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null));
                }
            });
        }, "pizza-bericht").start();
    }

    private void knoepfe(boolean an) {
        teilen.setEnabled(an);
        speichern.setEnabled(an);
    }

    private void gescheitert(Exception e) {
        Log.w("pizza", "Bericht", e);
        knoepfe(true);
        stand.setText(getString(R.string.melden_fehler, String.valueOf(e.getMessage())));
    }

    private void packe(OutputStream o, String w, boolean alles) throws IOException {
        try (ZipOutputStream z = new ZipOutputStream(o)) {
            z.putNextEntry(new ZipEntry("bericht.txt"));
            z.write(("Pizza-Fehlerbericht 1\n" + (alles ? "mit" : "ohne") + " Eingaben\n" + getPackageName() + "\n\n" + w + "\n").getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
            for (File lauf : Protokoll.laeufe(this)) {
                File[] dateien = lauf.listFiles();
                if (dateien == null) continue;
                for (File f : dateien) {
                    if (!alles && EINGABEN.contains(f.getName())) continue;
                    try (InputStream i = new FileInputStream(f)) {
                        eintrag(z, lauf.getName() + "/" + f.getName(), i);
                    }
                }
            }
            // Das Programm gehört dazu: Nur mit genau diesem lässt sich die Fahrt abspielen
            try (InputStream i = getAssets().open("programm.pkarton")) {
                eintrag(z, "programm.pkarton", i);
            } catch (FileNotFoundException e) {
                Log.w("pizza", "Bericht", e);
            }
        }
    }

    private static void eintrag(ZipOutputStream z, String name, InputStream i) throws IOException {
        z.putNextEntry(new ZipEntry(name));
        Protokoll.kopiere(i, z);
        z.closeEntry();
    }
}
