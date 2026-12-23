package pizza.huelle;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.SystemClock;
import android.text.InputType;
import android.view.ActionMode;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;

/**
 * Konsole: Mitschrift der Ausgaben, Eingabezeile, Zustand und „Nochmal“. Die Texte stehen in {@code src/konsole.rs}; hier wird nur
 * angehängt. Bleibt die Anzeige weit zurück, springt sie ans Ende ({@link #vorspulen}) und setzt Übersprungenes später davor.
 */
final class Konsole implements Ansicht {
    /** Nur an die Ansicht, übrige Arten der Stücke in {@link Textblock}; wie konsole::stueck in Rust. */
    private static final int LEEREN = 8, GEKUERZT = 12;
    /**
     * Ab dieser Länge beginnt ein neuer Textblock (ein einziger langer wäre bei jedem Anhängen neu zu setzen), nach dem Doppelten auch
     * mitten in einer Zeile. Mit TalkBack kürzer: Es liest immer einen ganzen Block vor.
     */
    private static final int BLOCK = 4000, BLOCK_VORLESEN = 400;
    /** So lange darf ein Bild mit neuer Ausgabe dauern (ms); danach richtet sich {@link #menge}. */
    private static final int BILD_MS = 40;
    /** Ein Sprung ans Ende füllt mindestens den Bildschirm (Maß wie {@link #menge}, gut 50 kurze Zeilen), sonst flackert eine Flut. */
    private static final int BILDSCHIRM = 1200;
    /** Wie die Mitschrift in Rust: Was darüber hinausgeht, entfällt oben. */
    private static final int HOECHSTENS_ZEICHEN = 256 * 1024, HOECHSTENS_ZEILEN = 5000;
    /** Nach einer Antwort bleibt die Eingabezeile so lange (ms) stehen; die Tastatur ginge sonst bei jeder Frage zu und wieder auf. */
    private static final int NACH_ANTWORT_MS = 400;
    private static final int VORLESEN_MS = 300, VORLESEN_HOECHSTENS = 600;

    // Gehört dem Lauf, nicht der Activity (hell/dunkel baut sie neu): Verlauf der Antworten und die angefangene
    private static final ArrayList<String> VERLAUF = new ArrayList<>();
    private static String entwurf = "";

    private final Huelle huelle;
    private final Wurzel wurzel;
    private final LinearLayout inhalt, text, zeile;
    private final ScrollView rolle;
    private final TextView zustand, gekuerzt;
    private final Button nochmal;
    private final EditText feld;
    private final AccessibilityManager hilfe;
    private final Runnable weiter = this::hole, aufraeumen = this::eingabeWeg, vorlesen = this::lies;

    private Textblock letzter;
    private int zeichen, zeilen;
    /** So viel Text je Bild (Zeichen plus Aufschlag je Zeile, Stücke bleiben ganz): Der Umbruch kostet je Gerät verschieden viel, eine Ausgabeflut hielte die App sonst an. */
    private int menge = 1000;
    private long letztesBild, gerollt;
    /** Am Ende stehen: neue Ausgabe und die Bildschirmtastatur schieben nach, bis der Nutzer hochrollt. */
    private boolean folgen = true;
    /** Oberhalb des Gezeigten kann noch etwas nachkommen. */
    private boolean aelteres = true;
    /** Oberster sichtbarer Block und sein Abstand zum Rand, während sich darüber etwas ändert. */
    private View anker;
    private int ankerLage;
    /** Der Nutzer wählt gerade Text aus; so lange kommt nichts dazu (jede Änderung beendete die Auswahl). */
    private ActionMode auswahl;

    /** Das Programm wartet auf eine Antwort. */
    private boolean offen;
    private boolean tastaturWunsch;
    private int eingabeart = -1, verlaufStelle;
    private String aufforderung = "", vorDemBlaettern = "";
    private final StringBuilder ansage = new StringBuilder();

    Konsole(Huelle h) {
        huelle = h;
        hilfe = h.getSystemService(AccessibilityManager.class);

        zustand = new TextView(h);
        zustand.setTextSize(12);
        zustand.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        zustand.setPadding(dp(10), dp(3), dp(10), dp(3));
        nochmal = knopf(R.string.nochmal, R.string.nochmal, () -> Neustart.starte(huelle));
        nochmal.setVisibility(View.GONE);
        Button mehr = knopf(R.string.mehr, R.string.mehr, null);
        mehr.setText("⋮");
        mehr.setTextSize(20);
        mehr.setTextColor(h.getColor(R.color.text2));
        mehr.setOnClickListener(this::menue);
        LinearLayout kopf = new LinearLayout(h);
        kopf.setGravity(Gravity.CENTER_VERTICAL);
        kopf.setPadding(dp(14), 0, dp(2), 0);
        // Bei großer Schrift bricht eher die Marke um, als dass die Knöpfe aus dem Bild rutschen
        FrameLayout marke = new FrameLayout(h);
        marke.addView(zustand, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        kopf.addView(marke, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        kopf.addView(nochmal);
        kopf.addView(mehr);
        melde(R.string.laeuft, h.getString(R.string.laeuft_lang), R.color.akzent, R.color.akzent_weich);

        gekuerzt = new TextView(h);
        gekuerzt.setText(R.string.gekuerzt);
        gekuerzt.setTextColor(h.getColor(R.color.text2));
        gekuerzt.setPadding(0, 0, 0, dp(6));
        gekuerzt.setVisibility(View.GONE);
        text = new LinearLayout(h);
        text.setOrientation(LinearLayout.VERTICAL);
        inhalt = new LinearLayout(h);
        inhalt.setOrientation(LinearLayout.VERTICAL);
        inhalt.setPadding(dp(14), dp(2), dp(14), dp(16));
        inhalt.addView(gekuerzt);
        inhalt.addView(text);
        rolle = new ScrollView(h);
        rolle.setFillViewport(true);
        rolle.setDefaultFocusHighlightEnabled(false);
        if (Build.VERSION.SDK_INT >= 28) rolle.setAccessibilityPaneTitle(h.getString(R.string.ausgabe));
        rolle.addView(inhalt);
        rolle.setOnScrollChangeListener((v, x, y, altX, altY) -> {
            if (anker != null) return;
            folgen = y + rolle.getHeight() >= inhalt.getHeight() - dp(40);
            if (!folgen) gerollt = SystemClock.uptimeMillis();
        });
        rolle.addOnLayoutChangeListener((v, l, o, r, u, al, ao, ar, au) -> {
            if (folgen) zumEnde();
            else if (anker != null && anker.getParent() == text) rolle.scrollTo(0, text.getTop() + anker.getTop() + ankerLage);
            anker = null;
        });

        feld = new EditText(h);
        feld.setTypeface(Typeface.MONOSPACE);
        feld.setSingleLine(true);
        feld.setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
        feld.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        feld.setOnEditorActionListener((v, aktion, taste) -> {
            // Eine echte Eingabetaste meldet Drücken und Loslassen
            if (taste == null || taste.getAction() == KeyEvent.ACTION_DOWN) sende();
            return true;
        });
        feld.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override
            public void onInitializeAccessibilityNodeInfo(View v, AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v, i);
                // Worum es geht, steht sonst nur in der Ausgabe darüber
                if (!aufforderung.isEmpty()) i.setHintText(aufforderung);
            }
        });
        Button senden = knopf(R.string.senden, R.string.senden, this::sende);
        Button ende = knopf(R.string.eingabe_ende, R.string.eingabe_ende_lang, () -> beantworte(null));
        zeile = new LinearLayout(h);
        zeile.setGravity(Gravity.CENTER_VERTICAL);
        zeile.setBackgroundColor(h.getColor(R.color.flaeche2));
        zeile.setPadding(dp(12), dp(4), dp(6), dp(4));
        zeile.addView(feld, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        zeile.addView(senden);
        zeile.addView(ende);
        zeile.setVisibility(View.GONE);

        wurzel = new Wurzel();
        wurzel.addView(kopf);
        wurzel.addView(rolle, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        wurzel.addView(zeile);
        verbinde();
    }

    private int dp(int n) {
        return Math.round(n * huelle.getResources().getDisplayMetrics().density);
    }

    private Button knopf(int text, int lang, Runnable was) {
        Button b = new Button(huelle, null, android.R.attr.borderlessButtonStyle);
        b.setAllCaps(false);
        b.setText(text);
        b.setContentDescription(huelle.getString(lang));
        b.setTextColor(huelle.getColor(R.color.akzent));
        b.setMinWidth(dp(48));
        b.setMinimumWidth(dp(48));
        if (was != null) b.setOnClickListener(v -> was.run());
        return b;
    }

    @Override
    public View sicht() {
        return wurzel;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.KONSOLE) plane();
        else if (art == Nachricht.EINGABE) eingabe((int) zahl, text);
        else if (art == Nachricht.ENDE) ende((int) zahl);
    }

    @Override
    public void gezeigt(boolean an) {
        if (!an) {
            // Gleich und nicht erst nach NACH_ANTWORT_MS: Die nächste Ansicht will die Tastatur vielleicht selbst
            eingabeWeg();
            return;
        }
        plane();
        // Die Frage kam, als die Konsole noch verdeckt war: Den Fokus hat dann der erste Knopf bekommen
        if (offen) frage();
    }

    /** Die App ist wieder zu sehen. */
    @Override
    public void sichtbar() {
        plane();
    }

    @Override
    public boolean vollbild() {
        return false;
    }

    @Override
    public boolean zurueck() {
        return false;
    }

    @Override
    public void festhalten() {
        Protokoll.bild(huelle, null);
    }

    @Override
    public void entferne() {
        entwurf = feld.getText().toString();
        for (Runnable r : new Runnable[] {weiter, aufraeumen, vorlesen}) wurzel.removeCallbacks(r);
    }

    // ------------------------------------------------------------ Zustand und Menü

    /** Marke oben links, wie über der Konsole des Playgrounds. */
    private void melde(int kurz, String lang, int farbe, int grund) {
        melde(huelle.getString(kurz), lang, farbe, grund);
    }

    private void melde(String kurz, String lang, int farbe, int grund) {
        zustand.setText(kurz);
        zustand.setContentDescription(lang);
        zustand.setTextColor(huelle.getColor(farbe));
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(99));
        g.setColor(huelle.getColor(grund));
        zustand.setBackground(g);
    }

    private void ende(int code) {
        eingabe(-1, "");
        eingabeWeg();
        nochmal.setVisibility(View.VISIBLE);
        switch (code) {
            case 0: melde(R.string.exit_0, huelle.getString(R.string.exit_0_lang), R.color.erfolg, R.color.erfolg_weich); break;
            case 1: melde(R.string.exit_1, huelle.getString(R.string.exit_1_lang), R.color.warnung, R.color.warnung_weich); break;
            case 2: melde(R.string.exit_2, huelle.getString(R.string.exit_2_lang), R.color.fehler, R.color.fehler_weich); break;
            case 3: melde(R.string.exit_3, huelle.getString(R.string.exit_3_lang), R.color.info, R.color.info_weich); break;
            case 39: melde(R.string.exit_39, huelle.getString(R.string.exit_39_lang), R.color.fehler, R.color.fehler_weich); break;
            default:
                melde(huelle.getString(R.string.exit_sonst, code), huelle.getString(R.string.exit_sonst_lang, code), R.color.fehler, R.color.fehler_weich);
        }
    }

    private void menue(View knopf) {
        PopupMenu m = new PopupMenu(huelle, knopf, Gravity.END);
        m.getMenu().add(0, R.string.kopieren, 0, R.string.kopieren);
        m.getMenu().add(0, R.string.leeren, 1, R.string.leeren);
        if (Protokoll.an()) m.getMenu().add(0, R.string.melden, 2, R.string.melden);
        m.setOnMenuItemClickListener(i -> {
            if (auswahl != null) auswahl.finish();
            if (i.getItemId() == R.string.kopieren) kopiere();
            else if (i.getItemId() == R.string.melden) huelle.melden();
            else leereAlles();
            return true;
        });
        m.show();
    }

    private void kopiere() {
        merkeAlles();
        try {
            huelle.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText(huelle.getString(R.string.ausgabe), Kern.text()));
        } catch (RuntimeException e) {
            // Die Zwischenablage nimmt nicht beliebig viel (TransactionTooLargeException)
            Toast.makeText(huelle, R.string.zu_lang, Toast.LENGTH_SHORT).show();
            return;
        }
        // Ab Android 13 zeigt das System selbst an, was kopiert wurde
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(huelle, R.string.kopiert, Toast.LENGTH_SHORT).show();
    }

    // ------------------------------------------------------------ Ausgabe

    /** Ein Durchgang je Bild, egal wie oft das Programm schreibt. */
    private void plane() {
        wurzel.removeCallbacks(weiter);
        wurzel.postOnAnimation(weiter);
    }

    private void hole() {
        // Eine abgelöste Ansicht (Ende einer Auswahl beim Wechsel hell/dunkel) nähme der neuen sonst Stücke weg
        if (auswahl != null || !Kern.verbunden(huelle)) return;
        // Was niemand sieht, wird auch nicht gesetzt: Verdeckte Blöcke misst Android erst beim Zurückkommen, alle in einem Bild, und die
        // App stünde. Der Text wartet in der Mitschrift; danach geht es wie nach einer Flut ans Ende (vorspulen).
        if (!huelle.zeigt(this)) {
            letztesBild = 0;
            return;
        }
        long jetzt = SystemClock.uptimeMillis();
        if (letztesBild != 0) menge = jetzt - letztesBild > BILD_MS ? Math.max(200, menge / 2) : Math.min(16000, menge * 2);
        letztesBild = jetzt;
        int genug = menge;
        if (vorspulen(Math.max(menge, BILDSCHIRM))) {
            leere();
            genug = Math.max(menge, BILDSCHIRM);
        }
        for (int n = 0, art; n < genug; ) {
            if ((art = holeStueck()) == 0) {
                if (letzter != null) letzter.setze();
                kuerze();
                if (aelteres) holeAelteres(jetzt);
                else letztesBild = 0;
                return;
            }
            String s = Kern.text();
            int vorher = zeilen;
            if (art == LEEREN) {
                leere();
            } else {
                haenge(art, s);
                sageAn(art, s);
            }
            // Jede Zeile ist ein Absatz und kostet beim Umbruch weit mehr als ihre Zeichen (wie aufwand in Rust)
            n += s.length() + 1 + 15 * Math.max(0, zeilen - vorher);
        }
        // null: Das letzte Stück war ein LEEREN
        if (letzter != null) letzter.setze();
        kuerze();
        plane();
    }

    /** Setzt einen Block Übersprungenes davor. */
    private void holeAelteres(long jetzt) {
        // Nicht mitten im Wischen: Die Bewegung rechnet mit den alten Lagen
        if (!folgen && jetzt - gerollt < 200) {
            letztesBild = 0;
            wurzel.removeCallbacks(weiter);
            wurzel.postDelayed(weiter, 200);
            return;
        }
        Textblock b = null;
        for (int art; (art = holeAelter(menge)) != 0; ) {
            String s = Kern.text();
            if (art == GEKUERZT) {
                merkeAnker();
                gekuerzt.setVisibility(View.VISIBLE);
                continue;
            }
            if (b == null) b = block();
            b.dazu(art, s, breite());
            zeichen += s.length();
        }
        if (b == null) {
            aelteres = false;
            letztesBild = 0;
            return;
        }
        merkeAnker();
        b.setze();
        zeilen += b.zeilen();
        text.addView(b, 0);
        plane();
    }

    private void zumEnde() {
        rolle.scrollTo(0, Math.max(0, inhalt.getHeight() - rolle.getHeight()));
    }

    /** Wer hochgerollt hat, sieht nach Änderungen darüber dieselbe Stelle. */
    private void merkeAnker() {
        if (folgen || anker != null) return;
        int y = rolle.getScrollY() - text.getTop();
        for (int i = 0; i < text.getChildCount(); i++) {
            View v = text.getChildAt(i);
            if (v.getBottom() > y) {
                anker = v;
                ankerLage = y - v.getTop();
                return;
            }
        }
    }

    private void leere() {
        text.removeAllViews();
        gekuerzt.setVisibility(View.GONE);
        letzter = null;
        zeichen = zeilen = 0;
        aelteres = true;
        // Die Stelle, an der jemand las, gibt es nicht mehr (wie im Playground)
        folgen = true;
    }

    /** Oben entfällt, was zu viel ist – solange der Nutzer weiter oben liest, etwas später. */
    private void kuerze() {
        int mal = folgen ? 1 : 2;
        while (text.getChildCount() > 1) {
            Textblock b = (Textblock) text.getChildAt(0);
            if (zeichen - b.laenge() < mal * HOECHSTENS_ZEICHEN && zeilen - b.zeilen() < mal * HOECHSTENS_ZEILEN) return;
            merkeAnker();
            zeichen -= b.laenge();
            zeilen -= b.zeilen();
            text.removeViewAt(0);
            gekuerzt.setVisibility(View.VISIBLE);
            aelteres = false;
        }
    }

    private Textblock block() {
        Textblock b = new Textblock(huelle);
        b.setCustomSelectionActionModeCallback(new ActionMode.Callback() {
            @Override
            public boolean onCreateActionMode(ActionMode m, Menu menu) {
                auswahl = m;
                return true;
            }

            @Override
            public boolean onPrepareActionMode(ActionMode m, Menu menu) {
                return false;
            }

            @Override
            public boolean onActionItemClicked(ActionMode m, MenuItem i) {
                return false;
            }

            @Override
            public void onDestroyActionMode(ActionMode m) {
                if (auswahl == m) auswahl = null;
                plane();
                // Danach soll die Tastatur wieder in die Eingabezeile schreiben
                wurzel.post(() -> {
                    if (offen && auswahl == null) feld.requestFocus();
                });
            }
        });
        return b;
    }

    private void haenge(int art, String s) {
        int block = hilfe.isTouchExplorationEnabled() ? BLOCK_VORLESEN : BLOCK;
        if (letzter == null || (letzter.amZeilenende() && letzter.laenge() > block) || letzter.laenge() > 2 * BLOCK) {
            if (letzter != null) letzter.setze();
            letzter = block();
            text.addView(letzter);
        }
        int vorher = letzter.zeilen();
        letzter.dazu(art, s, breite());
        zeilen += letzter.zeilen() - vorher;
        zeichen += s.length();
    }

    /** Platz für eine Zeile Text (Pixel). */
    private int breite() {
        int b = rolle.getWidth() > 0 ? rolle.getWidth() : huelle.getResources().getDisplayMetrics().widthPixels;
        return Math.max(1, b - inhalt.getPaddingLeft() - inhalt.getPaddingRight());
    }

    // ------------------------------------------------------------ Vorlesen

    /** TalkBack liest neue Ausgaben vor (wie {@code aria-live="polite"} im Playground), gesammelt und von einer Flut nur das Ende. */
    private void sageAn(int art, String s) {
        if (art == Textblock.ECHO || !hilfe.isTouchExplorationEnabled()) return;
        ansage.append(s);
        if (ansage.length() > 2 * VORLESEN_HOECHSTENS) ansage.delete(0, ansage.length() - VORLESEN_HOECHSTENS);
        wurzel.removeCallbacks(vorlesen);
        wurzel.postDelayed(vorlesen, VORLESEN_MS);
    }

    // Eine Live-Region läse bei jedem Anhängen den ganzen Block noch einmal vor
    @SuppressWarnings("deprecation")
    private void lies() {
        String s = ansage.substring(Math.max(0, ansage.length() - VORLESEN_HOECHSTENS)).trim();
        ansage.setLength(0);
        if (!s.isEmpty()) rolle.announceForAccessibility(s);
    }

    // ------------------------------------------------------------ Eingabe

    private void eingabe(int art, String frage) {
        offen = art >= 0;
        wurzel.removeCallbacks(aufraeumen);
        if (!offen) {
            if (zeile.getVisibility() == View.VISIBLE) {
                melde(R.string.laeuft, huelle.getString(R.string.laeuft_lang), R.color.akzent, R.color.akzent_weich);
                wurzel.postDelayed(aufraeumen, NACH_ANTWORT_MS);
            }
            return;
        }
        melde(R.string.wartet, huelle.getString(R.string.wartet), R.color.info, R.color.info_weich);
        aufforderung = frage.trim();
        verlaufStelle = VERLAUF.size();
        if (art != eingabeart) {
            eingabeart = art;
            // Zahl: nur andere Tastatur, kein Filter – was gültig ist, entscheidet das Programm wie überall
            feld.setRawInputType(art == 1
                    ? InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED
                    : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            feld.setHint(art == 1 ? R.string.eingabe_zahl : R.string.eingabe);
            huelle.getSystemService(InputMethodManager.class).restartInput(feld);
        }
        if (!entwurf.isEmpty()) {
            setze(entwurf);
            entwurf = "";
        }
        frage();
    }

    /** Eingabezeile mit Fokus und Tastatur. */
    private void frage() {
        zeile.setVisibility(View.VISIBLE);
        feld.requestFocus();
        folgen = true;
        tastatur(true);
        feld.post(() -> {
            zumEnde();
            fokusZurueck();
        });
    }

    /** Beim Start gibt Android ohne Berührung dem ersten Knopf den Fokus, auch wenn die Frage schon da war. */
    private void fokusZurueck() {
        if (offen && auswahl == null && !feld.hasFocus()) feld.requestFocus();
    }

    private void eingabeWeg() {
        wurzel.removeCallbacks(aufraeumen);
        // Schon Getipptes wartet auf die nächste Frage
        zeile.setVisibility(View.GONE);
        tastatur(false);
    }

    private void tastatur(boolean an) {
        InputMethodManager t = huelle.getSystemService(InputMethodManager.class);
        // Ohne Fokus des Fensters (App startet gerade) verfiele die Bitte
        tastaturWunsch = an && !wurzel.hasWindowFocus();
        if (!an) t.hideSoftInputFromWindow(wurzel.getWindowToken(), 0);
        else if (!tastaturWunsch) feld.post(() -> t.showSoftInput(feld, 0));
    }

    private void setze(String s) {
        feld.setText(s);
        feld.setSelection(feld.length());
    }

    private void sende() {
        beantworte(feld.getText().toString());
    }

    /** {@code null} = Ende der Eingabe. Wer schon tippt, bevor die nächste Frage da ist, behält seinen Text. */
    private void beantworte(String s) {
        if (!offen) return;
        offen = false;
        if (s != null && !s.isEmpty() && (VERLAUF.isEmpty() || !VERLAUF.get(VERLAUF.size() - 1).equals(s))) {
            VERLAUF.add(s);
            if (VERLAUF.size() > 100) VERLAUF.remove(0);
        }
        feld.setText("");
        antworte(s);
    }

    /** Frühere Antworten mit ↑ und ↓, wie im Playground. */
    private boolean blaettere(int um) {
        int neu = verlaufStelle + um;
        if (neu < 0 || neu > VERLAUF.size()) return false;
        if (verlaufStelle == VERLAUF.size()) vorDemBlaettern = feld.getText().toString();
        verlaufStelle = neu;
        setze(neu == VERLAUF.size() ? vorDemBlaettern : VERLAUF.get(neu));
        return true;
    }

    /** Echte Tastatur, während das Programm fragt. */
    private boolean taste(KeyEvent e) {
        int k = e.getKeyCode();
        if (e.isCtrlPressed()) {
            if (k != KeyEvent.KEYCODE_D) return false;
            beantworte(null);
            return true;
        }
        if (k == KeyEvent.KEYCODE_PAGE_UP || k == KeyEvent.KEYCODE_PAGE_DOWN) return rolle.pageScroll(k == KeyEvent.KEYCODE_PAGE_UP ? View.FOCUS_UP : View.FOCUS_DOWN);
        if (feld.hasFocus()) return (k == KeyEvent.KEYCODE_DPAD_UP && blaettere(-1)) || (k == KeyEvent.KEYCODE_DPAD_DOWN && blaettere(1));
        // Tippen landet immer in der Eingabezeile, auch wenn gerade die Ausgabe den Fokus hat (auswählbarer Text nimmt ihn sich) oder ein
        // Knopf; der behält nur Leertaste und Enter
        int c = e.getUnicodeChar();
        if (k != KeyEvent.KEYCODE_TAB && (rolle.hasFocus() ? c != 0 : c > ' ')) feld.requestFocus();
        return false;
    }

    private final class Wurzel extends LinearLayout {
        Wurzel() {
            super(huelle);
            setOrientation(VERTICAL);
        }

        @Override
        public boolean dispatchKeyEvent(KeyEvent e) {
            return (offen && e.getAction() == KeyEvent.ACTION_DOWN && taste(e)) || super.dispatchKeyEvent(e);
        }

        @Override
        public void onWindowFocusChanged(boolean da) {
            super.onWindowFocusChanged(da);
            if (da) post(Konsole.this::fokusZurueck);
            if (da && tastaturWunsch) tastatur(true);
        }
    }

    private static native void verbinde();
    /** Art des nächsten Stücks (Text mit {@link Kern#text()}), 0 = nichts mehr. */
    private static native int holeStueck();
    /** Weit zurück? Dann geht es kurz vor dem Ende weiter ({@code menge} wie {@link #menge}), und die Ansicht fängt neu an. */
    private static native boolean vorspulen(int menge);
    /** Wie {@link #holeStueck}, aber Übersprungenes: ein Block von hinten nach vorn, 0 = Block zu Ende; gleich 0 = keiner mehr. */
    private static native int holeAelter(int menge);
    /** Legt die ganze Mitschrift bereit ({@link Kern#text()}). */
    private static native void merkeAlles();
    /** Wie {@code Bote.leeren()}. */
    private static native void leereAlles();
    /** Antwort auf {@link Nachricht#EINGABE}; {@code null} = Ende der Eingabe. */
    private static native void antworte(String text);
}
